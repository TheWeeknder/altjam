import type { HoldMinutes, HoldView } from '../../shared/hold.js';
import {
  REDIRECT_URI,
  type AccountView,
  type AppChoice,
  type AppState,
  type Channel,
  type FailReason,
  type GlassLevel,
  type Request,
  type Response,
  type Result,
  type StartupView,
  type TextSize,
  type WebPage,
} from '../../shared/ipc.js';
import { profileView, settingsView } from '../app-state.js';
import { checkClientId } from '../config/client-id.js';
import { normalizePlaylist } from '../config/playlist.js';
import { appKey } from '../core/config.js';
import { NEUTRAL_APPS } from '../core/neutral-apps.js';
import { coreProfileId } from '../data/config-service.js';
import type { ProfileService } from '../data/profile-service.js';
import type { SettingsService } from '../data/settings-service.js';
import { ValidationError } from '../data/validation.js';
import type { Covers } from '../music/covers.js';
import type { PlaylistLengths } from '../music/lengths.js';
import { QUOTA_MESSAGE, type PlaylistSource, type PlayResult } from '../music/music-provider.js';
import type { PlayerResult, PlayerSource } from '../music/spotify/player.js';
import type { NowPlaying } from '../now-playing.js';
import { NOT_ALLOWLISTED } from '../../shared/status.js';
import { statusFor } from '../play-controller.js';
import { CHANNELS, VALIDATORS } from './validate.js';

/** Everything the handlers need, passed in so they can be tested without Electron. */
export type HandlerDeps = {
  profiles: ProfileService;
  settings: SettingsService;
  state: () => AppState;
  account: () => AccountView;
  recentApps: () => AppChoice[];
  runningApps: (all: boolean) => Promise<AppChoice[]>;
  /** An app's official name seen this session, saved when it is linked (D52). */
  appName: (processName: string) => string | null;
  playlists: PlaylistSource;
  /** Playlist covers, in memory only (D41). */
  covers: Pick<Covers, 'remember' | 'dataUrl'>;
  /** Playlist lengths, in memory only (D44). */
  lengths: Pick<PlaylistLengths, 'remember' | 'get'>;
  /** Opens a `spotify:playlist:<id>` or `spotify:track:<id>` URI in the Spotify app. */
  openInSpotify: (uri: string) => Promise<void>;
  /** Now Playing (D43). */
  nowPlaying: Pick<NowPlaying, 'current' | 'soon'>;
  /** Spotify's player controls; null in mock mode. */
  player: PlayerSource | null;
  /** Play was pressed in the window: like the tray's Resume, it clears "Paused by you". */
  playPressed: () => void;
  /** Saves a checked Client ID and signs out (D72). */
  setClientId: (id: string) => Promise<void>;
  signIn: () => Promise<void>;
  cancelSignIn: () => void;
  signOut: () => Promise<void>;
  copyText: (text: string) => void;
  /** Opens one of WEB_PAGES in the browser. */
  openWeb: (url: string) => Promise<void>;
  testPlayback: (coreProfileId: string, playlistUri: string) => Promise<PlayResult>;
  /** "Keep current music" (D31); its changes reach the window through the hold callback. */
  holdStart: (minutes: HoldMinutes) => HoldView;
  /** "Let AltJam switch again". */
  holdStop: () => HoldView;
  /** "Start AltJam when I sign in to Windows" (D34); throws `unavailable` when not packaged. */
  setStartup: (on: boolean) => StartupView;
  /** The switch notifications (D45): saves the setting and returns it. */
  setNotifications: (on: boolean) => boolean;
  /** "Window glass" (D47): saves the level and returns it. */
  setGlass: (level: GlassLevel) => GlassLevel;
  /** "Text size" (D68): applies the size to the window, saves it and returns it. */
  setTextSize: (size: TextSize) => TextSize;
  ownProcess: string;
  /** Called after every successful change: pushes the new state to the window and the tray. */
  changed: () => void;
  log: (message: string) => void;
};

export type Handlers = { [C in Channel]: (input: unknown) => Promise<Result<Response<C>>> };

const FAILURE_MESSAGES: Record<FailReason, string> = {
  signedOut: 'Sign in to Spotify first.',
  spotifyNotOpen: 'Open the Spotify app on this PC, then try again.',
  premiumRequired: 'Playback needs Spotify Premium.',
  notAllowlisted: NOT_ALLOWLISTED,
  notAllowedNow: "Spotify doesn't allow that right now.",
  quotaExceeded: QUOTA_MESSAGE,
  error: "Spotify didn't answer as expected. Details are in altjam.log.",
};

const WEB_URLS: Record<WebPage, string> = {
  dashboard: 'https://developer.spotify.com/dashboard',
  terms: 'https://github.com/TheWeeknder/altjam/blob/main/TERMS.md',
  privacy: 'https://github.com/TheWeeknder/altjam/blob/main/PRIVACY.md',
};

type Runs = { [C in Channel]: (request: Request<C>) => Response<C> | Promise<Response<C>> };

/** The channels that change the app state: after each success, `changed` pushes the new one. */
const CHANGES: ReadonlySet<Channel> = new Set<Channel>([
  'profiles:create',
  'profiles:rename',
  'profiles:delete',
  'profiles:add-app',
  'profiles:remove-app',
  'profiles:set-playlist',
  'profiles:set-quiet',
  'settings:update',
  'ignored:add',
  'ignored:remove',
  'account:set-client-id',
  'account:sign-in',
  'account:sign-out',
  'startup:set',
  'notifications:set',
  'glass:set',
  'text-size:set',
]);

/**
 * One handler per channel. Each validates its input, calls a service, and returns a Result:
 * user-facing errors as their message, anything unexpected as a generic message (and a log line).
 * Handlers never throw, so no stack trace ever reaches the window.
 */
export function createHandlers(deps: HandlerDeps): Handlers {
  const { profiles, settings } = deps;

  /** Apps that can be picked: never the built-in neutral windows or AltJam itself. */
  const pickable = (app: AppChoice) => {
    const key = appKey(app.processName);
    return !NEUTRAL_APPS.has(key) && key !== appKey(deps.ownProcess);
  };
  const currentSettings = () => settingsView(settings.get(), settings.ignoredApps());
  const unavailable = (reason: FailReason) => new ValidationError('unavailable', FAILURE_MESSAGES[reason]);

  /** Sends one command to Spotify's player, then asks Now Playing to look again soon. */
  async function command(send: (player: PlayerSource) => Promise<PlayerResult<null>>, done?: () => void): Promise<null> {
    if (deps.player === null) throw new ValidationError('unavailable', 'Mock mode has no player to control.');
    const result = await send(deps.player);
    if (!result.ok) throw unavailable(result.reason);
    done?.();
    deps.nowPlaying.soon();
    return null;
  }

  const runs: Runs = {
    'state:get': () => deps.state(),
    'profiles:create': ({ name }) => profileView(profiles.create(name)),
    'profiles:rename': ({ profileId, name }) => profileView(profiles.rename(profileId, name)),
    'profiles:delete': ({ profileId }) => {
      profiles.delete(profileId);
      return null;
    },
    'profiles:add-app': ({ profileId, processName }) =>
      profileView(profiles.addApp(profileId, processName, deps.appName(processName))),
    'profiles:remove-app': ({ profileId, processName }) => profileView(profiles.removeApp(profileId, processName)),
    'profiles:set-playlist': ({ profileId, playlist, name }) => profileView(profiles.setPlaylist(profileId, playlist, name)),
    'profiles:set-quiet': ({ profileId, quiet }) => profileView(profiles.setQuiet(profileId, quiet)),
    'settings:update': ({ enterDwellSec, leaveDwellSec, overrideMin }) => {
      settings.update({
        ...(enterDwellSec === undefined ? {} : { enterDwellMs: enterDwellSec * 1000 }),
        ...(leaveDwellSec === undefined ? {} : { leaveDwellMs: leaveDwellSec * 1000 }),
        ...(overrideMin === undefined ? {} : { manualOverrideMs: overrideMin * 60_000 }),
      });
      return currentSettings();
    },
    'ignored:add': ({ processName }) => {
      settings.addIgnored(processName);
      return currentSettings();
    },
    'ignored:remove': ({ processName }) => {
      settings.removeIgnored(processName);
      return currentSettings();
    },
    'apps:recent': () => deps.recentApps().filter(pickable),
    'apps:running': async ({ all }) => (await deps.runningApps(all)).filter(pickable),
    'playlists:list': async ({ fresh }) => {
      const result = await deps.playlists.listPlaylists(fresh);
      if (!result.ok) throw unavailable(result.reason);
      // Refresh the cached names of linked playlists (display only, never logged).
      if (profiles.refreshPlaylistNames(result.playlists) > 0) deps.changed();
      if (result.remembered !== true) {
        // Only for a new list: remembering drops the covers and lengths read so far.
        deps.covers.remember(result.playlists);
        deps.lengths.remember(result.playlists.map((p) => p.uri));
      }
      // The window gets only whether there's a cover, never its URL.
      return result.playlists.map(({ uri, name, trackCount, cover }) => ({ uri, name, trackCount, hasCover: cover !== null }));
    },
    'playlists:cover': ({ uri }) => deps.covers.dataUrl(uri),
    'playlists:length': ({ uri }) => deps.lengths.get(uri),
    'playlists:open': async ({ uri }) => {
      let spotifyUri: string;
      try {
        spotifyUri = normalizePlaylist(uri); // only ever spotify:playlist:<22-character id>
      } catch {
        throw new ValidationError('invalid', 'Invalid request: "uri" is not a Spotify playlist.', 'uri');
      }
      await deps.openInSpotify(spotifyUri);
      return null;
    },
    'nowplaying:get': () => deps.nowPlaying.current(),
    'nowplaying:open': async () => {
      const view = deps.nowPlaying.current();
      // Only the song in the last view, whose URI was checked when it was read.
      if (view.kind !== 'track' || view.trackUri === null) {
        throw new ValidationError('unavailable', 'No Spotify song is playing.');
      }
      await deps.openInSpotify(view.trackUri);
      return null;
    },
    'player:control': ({ action }) =>
      command(
        (player) => player.control(action),
        () => {
          if (action === 'play') deps.playPressed();
        },
      ),
    'player:volume': ({ percent }) => command((player) => player.setVolume(percent)),
    'account:set-client-id': async ({ clientId }) => {
      const { status, canChangeId } = deps.account();
      if (!canChangeId) throw new ValidationError('unavailable', 'The Client ID comes from the .env file. Change it there.');
      if (status === 'signingIn') throw new ValidationError('conflict', 'Cancel the sign-in first.');
      const id = checkClientId(clientId);
      if (id === null) {
        throw new ValidationError('invalid', 'That isn’t a Client ID. It has 32 letters and numbers, and is shown in your app’s settings in the Spotify dashboard.', 'clientId');
      }
      await deps.setClientId(id);
      return deps.account();
    },
    'account:sign-in': async () => {
      await deps.signIn();
      return deps.account();
    },
    'account:cancel-sign-in': () => {
      deps.cancelSignIn();
      return null;
    },
    'account:sign-out': async () => {
      const { status } = deps.account();
      if (status === 'mock') throw new ValidationError('unavailable', 'Mock mode has no Spotify account to sign out of.');
      if (status === 'signingIn') throw new ValidationError('conflict', 'Finish signing in in the browser first.');
      await deps.signOut();
      return deps.account();
    },
    'redirect-uri:copy': () => {
      deps.copyText(REDIRECT_URI);
      return null;
    },
    'web:open': async ({ page }) => {
      await deps.openWeb(WEB_URLS[page]);
      return null;
    },
    'hold:start': ({ minutes }) => deps.holdStart(minutes),
    'hold:stop': () => deps.holdStop(),
    'startup:set': ({ on }) => deps.setStartup(on),
    'notifications:set': ({ on }) => deps.setNotifications(on),
    'glass:set': ({ level }) => deps.setGlass(level),
    'text-size:set': ({ size }) => deps.setTextSize(size),
    'playback:test': async ({ profileId }) => {
      const profile = profiles.list().find((p) => p.id === profileId);
      if (profile === undefined) throw new ValidationError('notFound', 'That profile no longer exists.');
      if (profile.playlist === null) {
        throw new ValidationError('invalid', 'Pick a playlist for this profile first.', 'playlist');
      }
      const result = await deps.testPlayback(coreProfileId(profile.id), profile.playlist.uri);
      return { status: statusFor(profile.name, result) };
    },
  };

  function handler<C extends Channel>(channel: C): (input: unknown) => Promise<Result<Response<C>>> {
    return async (input) => {
      try {
        const value = await runs[channel](VALIDATORS[channel](input));
        if (CHANGES.has(channel)) deps.changed();
        return { ok: true, value };
      } catch (error) {
        if (error instanceof ValidationError) {
          return {
            ok: false,
            error: { code: error.code, message: error.message, ...(error.field ? { field: error.field } : {}) },
          };
        }
        deps.log(`ipc ${channel} failed: ${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error'}`);
        return { ok: false, error: { code: 'internal', message: 'Something went wrong. Details are in altjam.log.' } };
      }
    };
  }

  return Object.fromEntries(CHANNELS.map((channel) => [channel, handler(channel)])) as Handlers;
}
