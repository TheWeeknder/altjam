/**
 * The status texts of the tray, which the window also shows. The window's status dot (D42) goes by
 * them, so both sides take them from here. Pure, no DOM and no Node.
 */
import type { FailReason } from './ipc.js';

export const PLAYING = 'Playing: ';
/** A quiet profile's app is in front: playapp paused the music (D65). */
export const QUIET = 'Quiet: ';
export const PAUSED_BY_YOU = 'Paused by you';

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
