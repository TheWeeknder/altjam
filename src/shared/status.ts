/**
 * The status texts of the tray, which the window also shows. The window's status dot (D42) goes by
 * them, so both sides take them from here. Pure, no DOM and no Node.
 */
import type { FailReason } from './ipc.js';

export const PLAYING = 'Playing: ';
/** A quiet profile's app is in front: AltJam paused the music (D65). */
export const QUIET = 'Quiet: ';
export const PAUSED_BY_YOU = 'Paused by you';

/** What to do about `notAllowlisted`, now that everyone has their own Spotify app (D72). */
export const NOT_ALLOWLISTED =
  'Sign in with the Spotify account that made the Client ID, or add this account under User Management in the Spotify dashboard.';

/** Why nothing plays, in the tray's words. */
export const FAIL_STATUS: Record<FailReason, string> = {
  signedOut: 'Signed out',
  spotifyNotOpen: 'Spotify not open',
  premiumRequired: 'Premium required',
  notAllowlisted: 'Account not allowlisted',
  notAllowedNow: 'Not allowed right now',
  quotaExceeded: 'Spotify limit reached',
  error: 'Error (see log)',
};
