/** Limits shared by the main process (validation) and the settings window (forms). */
import { plural } from './plural.js';

/** A timing's bounds, in its own unit. `name` is the subject of its error messages. */
export type TimingRule = { name: string; unit: 'second' | 'minute'; min: number; max: number };

/** The bounds match the CHECK constraints in db/migrations.ts (D30). */
export const TIMING_RULES = {
  enterDwellMs: { name: 'The wait before the first playlist', unit: 'second', min: 3, max: 120 },
  leaveDwellMs: { name: 'The wait before switching playlists', unit: 'second', min: 5, max: 600 },
  manualOverrideMs: { name: 'The pause after you change the music yourself', unit: 'minute', min: 1, max: 60 },
} as const satisfies Record<string, TimingRule>;

export const UNIT_MS = { second: 1000, minute: 60_000 } as const;

/** "between 3 seconds and 120 seconds". */
export function rangeText({ min, max, unit }: TimingRule): string {
  return `between ${plural(min, unit)} and ${plural(max, unit)}`;
}

export const PROFILE_NAME_MAX = 40;
export const PLAYLIST_NAME_MAX = 200;
export const CLIENT_ID_INPUT_MAX = 200; // an ID has 32 characters; the rest is for spaces pasted with it
export const PLAYLIST_INPUT_MAX = 300;
export const PROCESS_NAME_MAX = 260;
