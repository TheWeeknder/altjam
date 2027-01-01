import type { HoldMinutes } from '../shared/hold.js';
import type { AppChoice, AppState, GlassLevel, NowPlayingView, PlayerAction, PlaylistChoiceView, TextSize, WebPage } from '../shared/ipc.js';
import type { SettingKey } from './model.js';

/** Something fetched on demand: shown as a button, "Loading…", the list or an error. */
export type Loadable<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'failed'; message: string };

/** Where an error from the main process is shown. */
export type Scope = 'create' | 'profile' | 'apps' | 'playlist' | 'settings' | 'ignored' | 'account' | 'clientId' | 'hold' | 'startup' | 'notifications' | 'glass' | 'textSize' | 'player';

export type Drafts = {
  newName: string;
  rename: string | null;
  appName: string;
  playlist: string;
  playlistQuery: string;
  ignoreName: string;
  clientId: string;
};

/** The window's state: the app state pushed by the main process, plus what's on screen. */
export type Ui = {
  app: AppState;
  /** Now Playing first (D42); 'profile' shows the selected profile. */
  tab: 'now' | 'profile' | 'settings';
  selectedId: number | null;
  error: { scope: Scope; message: string } | null;
  drafts: Drafts;
  confirmDelete: boolean;
  /** The New profile name field is open in the sidebar (D42). */
  creating: boolean;
  /** The playlist picker is open on the profile page. */
  pickerOpen: boolean;
  /** The Apps box shows its lists of apps to add (D54). */
  appPickerOpen: boolean;
  recent: Loadable<AppChoice[]>;
  running: Loadable<AppChoice[]>;
  /** What the Running now list shows (D39): every process or windowed apps, and its page. */
  runningAll: boolean;
  runningPage: number;
  playlists: Loadable<PlaylistChoiceView[]>;
  /** Covers as data: URLs by playlist URI, null when none could be loaded (D41). In memory only. */
  covers: Record<string, string | null>;
  /** Lengths in ms of the playlists of opened profiles, by URI (D59), null when unknown. In memory only. */
  lengths: Record<string, number | null>;
  /** What Spotify is playing, pushed by the main process (D43). */
  nowPlaying: NowPlayingView;
  /** The open profile's last test playback: the tray-style status, e.g. "Playing". */
  test: Loadable<string>;
  /** Typed timings, until saved; a missing key shows the current value. */
  settingDrafts: Partial<Record<SettingKey, string>>;
  settingErrors: Partial<Record<SettingKey, string>>;
  /** The timings were just saved: "Saved" shows until the next change (D69). */
  settingsSaved: boolean;
  /** Settings shows the form for another Client ID (D72). */
  changingId: boolean;
  /** The Redirect URI was just copied: "Copied" shows next to it. */
  redirectCopied: boolean;
  /** While the volume slider is held, nothing is rendered (which would drop the drag). */
  volumeHeld: boolean;
};

const emptyDrafts = (): Drafts => ({
  newName: '',
  rename: null,
  appName: '',
  playlist: '',
  playlistQuery: '',
  ignoreName: '',
  clientId: '',
});

export function initialUi(app: AppState, nowPlaying: NowPlayingView): Ui {
  const idle = { status: 'idle' } as const;
  return {
    app,
    tab: 'now',
    selectedId: null,
    error: null,
    drafts: emptyDrafts(),
    confirmDelete: false,
    creating: false,
    pickerOpen: false,
    appPickerOpen: false,
    recent: idle,
    running: idle,
    runningAll: false,
    runningPage: 0,
    playlists: idle,
    covers: {},
    lengths: {},
    nowPlaying,
    test: idle,
    settingDrafts: {},
    settingErrors: {},
    settingsSaved: false,
    changingId: false,
    redirectCopied: false,
    volumeHeld: false,
  };
}

/** Another profile, or none: a fresh editor. A new profile's typed name is kept. */
export function resetEditor(ui: Ui, selectedId: number | null): void {
  ui.selectedId = selectedId;
  ui.drafts = { ...emptyDrafts(), newName: ui.drafts.newName };
  ui.confirmDelete = false;
  ui.error = null;
  closeAppPicker(ui);
  ui.pickerOpen = false;
  ui.test = { status: 'idle' };
}

export function closeAppPicker(ui: Ui): void {
  ui.appPickerOpen = false;
  ui.running = { status: 'idle' };
  ui.runningAll = false;
  ui.runningPage = 0;
  ui.drafts.appName = '';
  if (ui.error?.scope === 'apps') ui.error = null;
}

/** After sign-out: the playlists, covers and lengths belonged to that account. */
export function clearPlaylists(ui: Ui): void {
  ui.playlists = { status: 'idle' };
  ui.covers = {};
  ui.lengths = {};
  ui.pickerOpen = false;
}

export type Actions = {
  showTab(tab: Ui['tab']): void;
  open(profileId: number | null): void;
  /** Keeps what's typed; re-renders only when asked (e.g. a live filter). */
  draft(key: keyof Drafts, value: string, rerender?: boolean): void;
  /** Opens or closes the New profile field in the sidebar. */
  showCreate(open: boolean): void;
  createProfile(): void;
  /** Opens (with the current name) or closes the rename field. */
  showRename(open: boolean): void;
  renameProfile(): void;
  deleteProfile(): void;
  /** Opens the lists of apps to add, with fresh recent apps, or closes them (D54). */
  showAppPicker(open: boolean): void;
  /** Without a name: the typed one. */
  addApp(processName?: string): void;
  removeApp(processName: string): void;
  /** all: every running process; otherwise only apps with a window (D39). Back to page 1. */
  loadRunning(all: boolean): void;
  showRunningPage(page: number): void;
  /** Opens the playlist picker, loading the list if it isn't there yet, or closes it. */
  showPicker(open: boolean): void;
  /** fresh: ask Spotify again; otherwise AltJam may still have the list (D59). */
  loadPlaylists(fresh?: boolean): void;
  /** Without arguments: the pasted link or URI. */
  setPlaylist(choice?: PlaylistChoiceView): void;
  /** A quiet profile pauses the music instead of playing its playlist (D65). */
  setQuiet(on: boolean): void;
  /** "Open Spotify": the playlist in the Spotify app (D41). */
  openPlaylist(uri: string): void;
  /** Now Playing's buttons (D43). */
  control(action: PlayerAction): void;
  /** Sent when the slider is let go, not on every move. */
  setVolume(percent: number): void;
  /** While the volume slider is held, pushes don't re-render (which would drop the drag). */
  dragVolume(on: boolean): void;
  /** "Open Spotify" for the song that's playing. */
  openTrack(): void;
  testPlayback(): void;
  draftSetting(key: SettingKey, value: string): void;
  saveSettings(): void;
  /** Without a name: the typed one. */
  ignoreApp(processName?: string): void;
  unignoreApp(processName: string): void;
  signIn(): void;
  cancelSignIn(): void;
  /** Opens the Client ID form in Settings, or closes it (D72). */
  showClientId(open: boolean): void;
  saveClientId(): void;
  copyRedirectUri(): void;
  openWeb(page: WebPage): void;
  signOut(): void;
  /** "Start AltJam when I sign in to Windows" (D34). */
  setStartup(on: boolean): void;
  setNotifications(on: boolean): void;
  setGlass(level: GlassLevel): void;
  setTextSize(size: TextSize): void;
  /** "Keep current music" with a timer, or until turned off (null). */
  startHold(minutes: HoldMinutes): void;
  /** "Let AltJam switch again". */
  releaseHold(): void;
};
