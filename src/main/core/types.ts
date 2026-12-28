/** What the focus watcher reports. 'none' = no focused window (lock screen, UAC prompt, ...). */
export type FocusInput =
  | { kind: 'focus'; processName: string; title: string; timestamp: number }
  | { kind: 'none'; timestamp: number };

/** Everything step() accepts. Time only ever enters through `timestamp` (ms). */
export type Input =
  | FocusInput
  | { kind: 'tick'; timestamp: number } // time passes, nothing else happens
  | { kind: 'manualOverride'; timestamp: number } // user took control: pause auto-switching
  | { kind: 'resumeAuto'; timestamp: number } // end the pause early
  | { kind: 'hold'; durationMs: number | null; timestamp: number } // "Keep current music": no switching (null = until released)
  | { kind: 'release'; timestamp: number } // end the hold
  | { kind: 'playResult'; profileId: string; outcome: PlayOutcome; timestamp: number } // what the music provider did with a play effect
  // Profiles or settings were edited: step() now gets the new config (D23). `pauseDeltaMs`: how much
  // longer (or, negative, shorter) the manual-override pause setting became (D58).
  | { kind: 'configChanged'; pauseDeltaMs?: number; timestamp: number };

/**
 * How a play effect ended: 'ok' = playing; 'overridden' = the user's own music is playing, so
 * nothing was sent; 'notOpen' = Spotify wasn't open, so it's tried again later (D64); 'failed' = it
 * couldn't play for another reason (Premium required, network, ...).
 */
export type PlayOutcome = 'ok' | 'overridden' | 'notOpen' | 'failed';

/** What step() asks the outside world to do. 'pause' is for a quiet profile (D65). */
export type Effect = { type: 'play'; profileId: string; playlistId: string } | { type: 'pause'; profileId: string };

/** `playlistId` is null for a quiet profile: its apps pause the music (D65). */
export type ProfileConfig = { id: string; playlistId: string | null; apps: string[] };

/** Validated config, built by createConfig(). */
export type Config = {
  readonly profiles: readonly ProfileConfig[];
  readonly enterDwellMs: number; // nothing playing yet -> wait this long before playing
  readonly leaveDwellMs: number; // another profile playing -> wait this long before switching
  readonly manualOverrideMs: number; // how long a manual override pauses auto-switching
  /** lower-case process name -> profile id */
  readonly profileByApp: ReadonlyMap<string, string>;
  /** lower-case process names that are ignored completely (default: spotify.exe) */
  readonly ignoredApps: ReadonlySet<string>;
  /** playapp's own process, lower-case (electron.exe in dev, playapp.exe packaged): always neutral */
  readonly ownProcess: string | null;
};

/** "Keep current music": until = when it ends on its own, or null for "until released". */
export type Hold = { until: number | null };

/** A profile waiting for its dwell time to pass before it plays. `retry`: 1 for the first retry (D64), and so on. */
export type Candidate = { profileId: string; deadline: number; retry?: number };

/** Plain data only. Titles are never stored here. */
export type State = {
  currentProfileId: string | null; // whose playlist is playing, or the quiet profile in front (null = nothing yet)
  currentPlaylistId: string | null; // the playlist sent for currentProfileId (null for a quiet one, or when that is null)
  focusedApp: string | null; // lower-case process name of the last non-neutral focus (never a title)
  focusedProfileId: string | null; // profile of the last non-neutral focus (null = unlinked or unknown)
  candidate: Candidate | null;
  retries: number; // which retry the last play was, 0 for a normal one (D64)
  pausedUntil: number | null; // end of a manual override
  hold: Hold | null; // "Keep current music" is on: nothing is played until it ends (D31)
  lockedSince: number | null; // PC locked since then: the dwell is paused
  nextDeadline: number | null; // earliest time step() needs a tick (pause end, hold end, or dwell end if unlocked)
  lastTimestamp: number | null; // latest input time seen; earlier timestamps are clamped up to it
};

export type StepResult = { state: State; effects: Effect[] };
