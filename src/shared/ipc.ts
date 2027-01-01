/**
 * The settings window's API: what the preload exposes as `window.altjam`, and what the main
 * process handles. Types and a few constants, shared by main, preload and renderer.
 * Nothing here can carry a token: views are built from these types, never from auth objects.
 */

import type { HoldMinutes, HoldView } from './hold.js';

export type ErrorCode = 'invalid' | 'conflict' | 'notFound' | 'unavailable' | 'internal';

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: ErrorCode; message: string; field?: string } };

export type ProfileView = {
  id: number;
  name: string;
  apps: string[];
  /** Official names of the apps that have one, by process name as in `apps` (D52). */
  appNames: Record<string, string>;
  playlist: { uri: string; name: string | null } | null;
  /** Its apps pause the music instead of playing the playlist, which stays saved (D65). */
  quiet: boolean;
  /** false until the profile has at least one app, and a playlist or `quiet` (D24, D65) */
  active: boolean;
};

export type SettingsView = {
  enterDwellSec: number;
  leaveDwellSec: number;
  overrideMin: number;
  ignoredApps: string[];
};

export type AccountView = {
  mode: 'mock' | 'spotify';
  /** noClientId: the user hasn't made their own Spotify app yet (D72). */
  status: 'mock' | 'noClientId' | 'signedOut' | 'signingIn' | 'signedIn';
  /** False when the Client ID comes from a .env, which the window can't change. */
  canChangeId: boolean;
};

/** What the user registers in their Spotify app. Spotify accepts any port with PKCE, so the real one differs. */
export const REDIRECT_URI = 'http://127.0.0.1:8888/callback';

/** The web pages the window can open in the browser (D72), and no others. */
export const WEB_PAGES = ['dashboard', 'terms', 'privacy'] as const;
export type WebPage = (typeof WEB_PAGES)[number];

/** "Start AltJam when I sign in to Windows" (D34): available only in the packaged app. */
export type StartupView = { available: boolean; on: boolean };

export type AppState = {
  profiles: ProfileView[];
  settings: SettingsView;
  /** Fixed system entries the user can't remove or link (design doc section 5). */
  neutral: { builtIn: string[]; explorerOverlays: string[]; ownProcess: string };
  account: AccountView;
  trayStatus: string;
  /** "Keep current music" (D31). */
  hold: HoldView;
  /** When the "Paused by you" pause ends (ms since 1970), or null when not paused (D50). */
  pausedUntil: number | null;
  startup: StartupView;
  /** "Show a notification when AltJam switches or pauses" (D45, D49). */
  notifications: boolean;
  /** How see-through the window is (D47). */
  glass: GlassLevel;
  /** How large the window's text and buttons are (D68). */
  textSize: TextSize;
  /** The Windows accent colour as '#rrggbb', or null to use the default blue (D38). */
  accent: string | null;
  /** The profile whose playlist AltJam last started, or null, also for a quiet one (D42: the equalizer and status pill). */
  playingProfileId: number | null;
};

/** Why Spotify didn't do something. The tray, the window and the notifications each word it their own way. */
export type FailReason =
  | 'signedOut'
  | 'spotifyNotOpen'
  | 'premiumRequired'
  | 'notAllowlisted'
  | 'notAllowedNow'
  | 'quotaExceeded'
  | 'error';

/** Why Now Playing has nothing to show (D43). */
export type NowPlayingProblem = 'mock' | FailReason;

/**
 * What Spotify is playing (D43), pushed to the window while it's open. Song and artist names are
 * display only: never logged or stored. `art` is the album cover as a data: URL.
 */
export type NowPlayingView =
  | { kind: 'unavailable'; problem: NowPlayingProblem }
  | { kind: 'nothing' } // no active device, or nothing loaded
  | { kind: 'other'; isPlaying: boolean } // a podcast, an ad or something unknown
  | {
      kind: 'track';
      name: string;
      artists: string[];
      /** spotify:track:<id>, or null for a local file (no Spotify page to open). */
      trackUri: string | null;
      /** The playlist it's playing from, normalized, or null (an album, an artist...). */
      playlistUri: string | null;
      isPlaying: boolean;
      progressMs: number;
      durationMs: number;
      /** When progressMs was read (Date.now()), so the window can move the bar on its own. */
      readAt: number;
      /** 0–100, or null when the device doesn't allow setting it. */
      volume: number | null;
      can: { previous: boolean; next: boolean; pause: boolean; resume: boolean };
      art: string | null;
    };

export type PlayerAction = 'previous' | 'next' | 'pause' | 'play';

/** The window's glass (D47): Clear and Balanced show more of the desktop than Solid. */
export const GLASS_LEVELS = ['clear', 'balanced', 'solid'] as const;
export type GlassLevel = (typeof GLASS_LEVELS)[number];

/** Text size (D68): everything in the window grows with it. */
export const TEXT_SIZES = ['normal', 'large', 'extraLarge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** An app for the app picker: a process name (never a window title) and its description. */
export type AppChoice = { processName: string; description: string | null };

/** `hasCover`: the window can ask `playlists:cover` for it; the cover URL itself never leaves main (D41). */
export type PlaylistChoiceView = { uri: string; name: string; trackCount: number | null; hasCover: boolean };

export interface IpcApi {
  'state:get': { request: undefined; response: AppState };
  'profiles:create': { request: { name: string }; response: ProfileView };
  'profiles:rename': { request: { profileId: number; name: string }; response: ProfileView };
  'profiles:delete': { request: { profileId: number }; response: null };
  'profiles:add-app': { request: { profileId: number; processName: string }; response: ProfileView };
  'profiles:remove-app': { request: { profileId: number; processName: string }; response: ProfileView };
  'profiles:set-playlist': {
    request: { profileId: number; playlist: string; name?: string | null };
    response: ProfileView;
  };
  'profiles:set-quiet': { request: { profileId: number; quiet: boolean }; response: ProfileView };
  'settings:update': {
    request: { enterDwellSec?: number; leaveDwellSec?: number; overrideMin?: number };
    response: SettingsView;
  };
  'ignored:add': { request: { processName: string }; response: SettingsView };
  'ignored:remove': { request: { processName: string }; response: SettingsView };
  'apps:recent': { request: undefined; response: AppChoice[] };
  /** all: every process in the session; otherwise only apps with a window (D39). */
  'apps:running': { request: { all: boolean }; response: AppChoice[] };
  /** `fresh`: ask Spotify again (Reload); otherwise the list may be up to an hour old (D59). */
  'playlists:list': { request: { fresh: boolean }; response: PlaylistChoiceView[] };
  /** The cover of a playlist from the last list, as a data: URL, or null (D41). */
  'playlists:cover': { request: { uri: string }; response: string | null };
  /** A playlist's total length in ms, or null (D44). */
  'playlists:length': { request: { uri: string }; response: number | null };
  /** Opens the playlist in the Spotify app (D41). */
  'playlists:open': { request: { uri: string }; response: null };
  /** The latest Now Playing view; the window also gets each new one as a push (D43). */
  'nowplaying:get': { request: undefined; response: NowPlayingView };
  /** Opens the song that's playing in the Spotify app. */
  'nowplaying:open': { request: undefined; response: null };
  'player:control': { request: { action: PlayerAction }; response: null };
  'player:volume': { request: { percent: number }; response: null };
  /** Saves the user's own Client ID and signs out (D72). */
  'account:set-client-id': { request: { clientId: string }; response: AccountView };
  'account:sign-in': { request: undefined; response: AccountView };
  'account:cancel-sign-in': { request: undefined; response: null };
  /** Deletes the saved sign-in on this PC (D33). */
  'account:sign-out': { request: undefined; response: AccountView };
  /** Puts REDIRECT_URI on the clipboard. */
  'redirect-uri:copy': { request: undefined; response: null };
  'web:open': { request: { page: WebPage }; response: null };
  'playback:test': { request: { profileId: number }; response: { status: string } };
  'hold:start': { request: { minutes: HoldMinutes }; response: HoldView };
  /** "Let AltJam switch again": ends the hold and the manual-override pause. */
  'hold:stop': { request: undefined; response: HoldView };
  'startup:set': { request: { on: boolean }; response: StartupView };
  /** Turns the switch notifications on or off (D45). */
  'notifications:set': { request: { on: boolean }; response: boolean };
  /** How see-through the window is (D47). */
  'glass:set': { request: { level: GlassLevel }; response: GlassLevel };
  /** How large the text and buttons are (D68). */
  'text-size:set': { request: { size: TextSize }; response: TextSize };
}

export type Channel = keyof IpcApi;
export type Request<C extends Channel> = IpcApi[C]['request'];
export type Response<C extends Channel> = IpcApi[C]['response'];

/** Main -> window push, sent after every change. */
export const STATE_CHANGED = 'state:changed';

/** Main -> window push of each new Now Playing view (D43). */
export const NOW_PLAYING_CHANGED = 'nowplaying:changed';

/** `window.altjam` in the settings window. */
export type AltJamApi = {
  invoke<C extends Channel>(channel: C, request: Request<C>): Promise<Result<Response<C>>>;
  onStateChanged(listener: (state: AppState) => void): void;
  onNowPlaying(listener: (view: NowPlayingView) => void): void;
};
