import type { FailReason } from '../../../shared/ipc.js';
import { normalizePlaylist } from '../../config/playlist.js';
import { smallestCover } from '../covers.js';
import type {
  MusicProvider,
  PlaylistChoice,
  PlaylistListResult,
  PlaylistSource,
  PlayResult,
} from '../music-provider.js';
import { SignedOutError, type TokenSource } from './auth.js';
import {
  NoActiveDeviceError,
  NotAllowlistedError,
  PremiumRequiredError,
  QuotaExceededError,
  RestrictedError,
  SpotifyApiError,
} from './errors.js';
import { apiPath, type SpotifyApi } from './spotify-fetch.js';

type PlayerState = {
  is_playing?: boolean;
  device?: { is_active?: boolean };
  context?: { uri?: string } | null;
  progress_ms?: number | null;
  /** `linked_from`: the playlist's own song, when Spotify plays another copy of it. */
  item?: { uri?: string; linked_from?: { uri?: string } } | null;
  actions?: { disallows?: Record<string, boolean | undefined> };
};
/** Where a playlist was left, as PUT /me/player/play takes it. */
type Place = { offset: { uri: string }; position_ms: number };
type Device = { id: string | null; name: string; type: string; is_restricted?: boolean };
type Failure = Extract<PlayResult, { outcome: 'failed' }>;

/** At most 40 pages of 50 (2000 playlists), so a bad `next` can never loop forever. */
const MAX_PLAYLIST_PAGES = 40;
/** A playlist's length reads at most 20 pages of 100 songs (D44). */
const MAX_LENGTH_PAGES = 20;
/** Podcasts and local files have other URIs: a playlist left at one starts from the beginning. */
const TRACK_URI = /^spotify:track:[A-Za-z0-9]{22}$/;
/** How long a playlist list is reused, in memory only (D59). */
const LIST_MAX_AGE_MS = 60 * 60_000;

/**
 * Plays playlists in the Spotify desktop app through the Web API, following Spike B's rules:
 * - read the player first: never restart the playlist that is already playing;
 * - the user's own music (paused, or another playlist) is a manual override: don't play;
 * - with no active device, play on this computer's device by id;
 * - a playlist that was left goes on at the same song and position (D63);
 * - for a quiet profile, pause what is playing, and don't take that for the user's own pause (D65);
 * - no polling: at most 2 API calls per switch, 3 with a device lookup (1 more if Spotify refuses the place).
 */
export class SpotifyProvider implements MusicProvider, PlaylistSource {
  readonly name = 'spotify';
  private lastStarted: string | null = null; // the playlist playapp last started this session
  private premiumRequired = false; // after PREMIUM_REQUIRED, stop calling until the next sign-in
  private listed: { at: number; playlists: PlaylistChoice[] } | null = null;
  /** What playapp paused for a quiet profile (D65), until the next play. `context` as Spotify gave it. */
  private quieted: { context: string | null } | null = null;
  /** Where each playlist was left, by its URI (D63). In memory only, never logged. */
  private readonly places = new Map<string, Place>();

  constructor(
    private readonly api: SpotifyApi,
    private readonly auth: TokenSource,
    private readonly hostname: string,
    private readonly log: (message: string) => void,
    private readonly now: () => number = Date.now,
  ) {}

  play(playlistUri: string, { force }: { force: boolean }): Promise<PlayResult> {
    return this.run(async () => {
      const result = await this.switchTo(playlistUri, force);
      if (result.outcome === 'ok') {
        this.lastStarted = playlistUri;
        this.quieted = null;
        this.places.delete(playlistUri); // it plays on from here, so the old place must not be used again
      }
      return result;
    });
  }

  /** For a quiet profile (D65). Nothing playing, or Spotify closed, is fine: nothing is sent then. */
  pause(): Promise<PlayResult> {
    return this.run(async () => {
      const player = await this.readPlayer();
      if (player?.is_playing !== true) return { outcome: 'ok' };
      if (player.actions?.disallows?.pausing) return failed('notAllowedNow', 'Spotify disallows pausing now.');
      await this.api.request('PUT', '/me/player/pause');
      this.quieted = { context: player.context?.uri ?? null };
      return { outcome: 'ok' };
    });
  }

  /** What every play and pause shares: the first checks, readable failures and the log line. */
  private async run(task: () => Promise<PlayResult>): Promise<PlayResult> {
    if (!this.auth.isSignedIn()) return failed('signedOut', 'Not signed in to Spotify.');
    if (this.premiumRequired) return failed('premiumRequired', 'Playback needs Spotify Premium.');

    const before = this.api.calls;
    let result: PlayResult;
    try {
      result = await task();
    } catch (error) {
      result = this.toFailure(error);
    }
    this.log(`spotify: ${result.outcome}, ${this.api.calls - before} API call(s)`);
    return result;
  }

  /** After sign-out: forget this session's playlist, list, places and Premium result, which belong to that account. */
  signedOut(): void {
    this.listed = null;
    this.places.clear();
    this.quieted = null;
    this.lastStarted = null;
    this.premiumRequired = false;
  }

  /** After sign-in: GET /me. A 403 "not registered" means the account isn't on the allowlist. */
  async checkAccount(): Promise<PlayResult> {
    this.premiumRequired = false;
    try {
      await this.api.request('GET', '/me');
      return { outcome: 'ok' };
    } catch (error) {
      return this.toFailure(error);
    }
  }

  /**
   * The user's playlists for the picker (Spike B): follows `next` page by page, skips missing or
   * malformed entries and duplicates, and never trusts `total` (deleted playlists count in it).
   * The last list is reused for an hour, unless `fresh` (D59).
   */
  async listPlaylists(fresh = false): Promise<PlaylistListResult> {
    if (!this.auth.isSignedIn()) return { ok: false, reason: 'signedOut', message: 'Not signed in to Spotify.' };
    if (!fresh && this.listed !== null && this.now() - this.listed.at < LIST_MAX_AGE_MS) {
      return { ok: true, playlists: this.listed.playlists, remembered: true };
    }
    const before = this.api.calls;
    const playlists: PlaylistChoice[] = [];
    const seen = new Set<string>();
    let path: string | null = '/me/playlists?limit=50';
    try {
      for (let page = 0; path !== null; page++) {
        if (page === MAX_PLAYLIST_PAGES) {
          this.log(`spotify: playlist list stopped after ${MAX_PLAYLIST_PAGES} pages`);
          break;
        }
        const { data } = await this.api.request('GET', path);
        const { items, next } = readPage(data);
        for (const item of items) {
          const choice = toChoice(item);
          if (choice !== null && !seen.has(choice.uri)) {
            seen.add(choice.uri);
            playlists.push(choice);
          }
        }
        path = next;
      }
    } catch (error) {
      const failure = this.toFailure(error);
      return { ok: false, reason: failure.reason, message: failure.message };
    }
    this.log(`spotify: ${playlists.length} playlist(s) listed, ${this.api.calls - before} API call(s)`);
    if (this.auth.isSignedIn()) this.listed = { at: this.now(), playlists };
    return { ok: true, playlists };
  }

  /**
   * A playlist's total length in ms (D44), or null when it can't be read. 1 call per 100 songs,
   * at most MAX_LENGTH_PAGES. Asks only for the durations; if Spotify refuses that filter, the
   * first page is asked again without it. Entries are `item` now (`track` is deprecated).
   */
  async playlistLength(uri: string): Promise<number | null> {
    if (!this.auth.isSignedIn()) return null;
    const id = normalizePlaylist(uri).slice('spotify:playlist:'.length);
    const base = `/playlists/${id}/items?limit=100`;
    const filter = `&fields=${encodeURIComponent('next,items(item(duration_ms),track(duration_ms))')}`;
    let total = 0;
    let path: string | null = base + filter;
    try {
      for (let page = 0; path !== null && page < MAX_LENGTH_PAGES; page++) {
        let data: unknown;
        try {
          ({ data } = await this.api.request('GET', path));
        } catch (error) {
          if (page > 0 || path !== base + filter || error instanceof QuotaExceededError) throw error;
          path = base;
          ({ data } = await this.api.request('GET', path));
        }
        const { items, next } = readPage(data);
        for (const entry of items) {
          const e = entry as { item?: { duration_ms?: unknown } | null; track?: { duration_ms?: unknown } | null } | null;
          const ms = e?.item?.duration_ms ?? e?.track?.duration_ms;
          if (typeof ms === 'number' && ms > 0) total += ms;
        }
        path = next;
      }
    } catch (error) {
      this.log(`spotify: playlist length unavailable (${failureOf(error).reason})`);
      return null;
    }
    return total;
  }

  /** What is loaded in Spotify now, or null. Also keeps its place, since it may be left next (D63). */
  private async readPlayer(): Promise<PlayerState | null> {
    const { status, data } = await this.api.request('GET', '/me/player');
    const player = status === 200 ? (data as PlayerState | null) : null;
    if (player !== null) this.rememberPlace(player);
    return player;
  }

  private async switchTo(uri: string, force: boolean): Promise<PlayResult> {
    const player = await this.readPlayer();

    if (player !== null && player.device?.is_active !== false) {
      const context = player.context?.uri ?? null;
      const playing = player.is_playing === true;
      if (context === uri && playing) return { outcome: 'ok' }; // already playing: sending play would restart it

      // Only after playapp's first successful play, not right after "Resume switching", and not when
      // the music is still paused as playapp left it for a quiet profile.
      const pausedByUs = !playing && this.quieted !== null && this.quieted.context === context;
      const checkOverride = !force && this.lastStarted !== null && !pausedByUs;
      if (checkOverride && (!playing || context !== this.lastStarted)) return { outcome: 'overridden' };

      if (context === uri && !playing) {
        if (player.actions?.disallows?.resuming) return failed('notAllowedNow', 'Spotify disallows resuming now.');
        await this.api.request('PUT', '/me/player/play'); // resume where it was, don't restart
        return { outcome: 'ok' };
      }
      if (playing && player.actions?.disallows?.interrupting_playback) {
        return failed('notAllowedNow', 'Spotify disallows interrupting playback now.');
      }
      try {
        await this.start('/me/player/play', uri);
        return { outcome: 'ok' };
      } catch (error) {
        if (!(error instanceof NoActiveDeviceError)) throw error;
        // The device went away in between: fall through to the device lookup.
      }
    }

    const device = await this.findThisComputer();
    if (device === null) return failed('spotifyNotOpen', 'No Spotify device for this computer. Open the Spotify app.');
    await this.start(`/me/player/play?device_id=${encodeURIComponent(device)}`, uri);
    return { outcome: 'ok' };
  }

  /** Keeps the song and position of the playlist that is loaded now (D63). */
  private rememberPlace({ context, item, progress_ms }: PlayerState): void {
    const song = item?.linked_from?.uri ?? item?.uri ?? '';
    if (typeof context?.uri !== 'string' || !TRACK_URI.test(song) || typeof progress_ms !== 'number') return;
    this.places.set(context.uri, { offset: { uri: song }, position_ms: progress_ms });
  }

  /** Starts a playlist where it was left, or from the beginning when that isn't known or possible. */
  private async start(path: string, uri: string): Promise<void> {
    const place = this.places.get(uri);
    if (place !== undefined) {
      try {
        await this.api.request('PUT', path, { context_uri: uri, ...place });
        this.log('spotify: continued');
        return;
      } catch (error) {
        if (!isRefused(error)) throw error;
        this.places.delete(uri); // such as a song that was removed from the playlist
      }
    }
    await this.api.request('PUT', path, { context_uri: uri });
  }

  /** This computer's Spotify app: the Computer device named like this PC, or else the only one. */
  private async findThisComputer(): Promise<string | null> {
    const { data } = await this.api.request('GET', '/me/player/devices');
    const devices = ((data as { devices?: Device[] } | null)?.devices ?? []).filter(
      (d) => d.type === 'Computer' && d.id !== null && d.is_restricted !== true,
    );
    const named = devices.find((d) => d.name.toLowerCase() === this.hostname.toLowerCase());
    const pick = named ?? (devices.length === 1 ? devices[0] : undefined);
    return pick?.id ?? null;
  }

  private toFailure(error: unknown): Failure {
    const { reason, message } = failureOf(error);
    if (reason === 'premiumRequired') this.premiumRequired = true;
    return failed(reason, message);
  }
}

/** Why a Spotify call failed, as a FailReason and a message for the log. */
export function failureOf(error: unknown): { reason: FailReason; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof SignedOutError) return { reason: 'signedOut', message };
  if (error instanceof PremiumRequiredError) return { reason: 'premiumRequired', message };
  if (error instanceof NotAllowlistedError) return { reason: 'notAllowlisted', message };
  if (error instanceof RestrictedError) return { reason: 'notAllowedNow', message };
  if (error instanceof NoActiveDeviceError) return { reason: 'spotifyNotOpen', message };
  if (error instanceof QuotaExceededError) return { reason: 'quotaExceeded', message };
  return { reason: 'error', message };
}

/** Spotify didn't accept what was asked for (400, 404), rather than a missing device. */
function isRefused(error: unknown): boolean {
  return error instanceof SpotifyApiError && !(error instanceof NoActiveDeviceError) && [400, 404].includes(error.status);
}

function failed(reason: FailReason, message: string): Failure {
  return { outcome: 'failed', reason, message };
}

/** One page of a list: its entries, and the path of the next page or null. */
function readPage(data: unknown): { items: unknown[]; next: string | null } {
  const body = (data ?? {}) as { items?: unknown; next?: unknown };
  return {
    items: Array.isArray(body.items) ? body.items : [],
    next: typeof body.next === 'string' ? apiPath(body.next) : null,
  };
}

/** One playlist item, or null for a missing (null) entry or one without a usable uri and name. */
function toChoice(item: unknown): PlaylistChoice | null {
  if (typeof item !== 'object' || item === null) return null;
  const p = item as {
    uri?: unknown;
    name?: unknown;
    images?: unknown;
    items?: { total?: unknown };
    tracks?: { total?: unknown };
  };
  if (typeof p.uri !== 'string' || typeof p.name !== 'string' || p.name.trim() === '') return null;
  let uri: string;
  try {
    uri = normalizePlaylist(p.uri); // also checks it really is a playlist URI
  } catch {
    return null;
  }
  // `tracks` is deprecated in favour of `items` (Spike B); either may be missing.
  const total = p.items?.total ?? p.tracks?.total;
  return { uri, name: p.name, trackCount: typeof total === 'number' ? total : null, cover: smallestCover(p.images) };
}
