import { FAIL_STATUS, PAUSED_BY_YOU, PLAYING, QUIET } from '../shared/status.js';
import type { Effect, PlayOutcome } from './core/types.js';
import type { MusicProvider, PlayResult } from './music/music-provider.js';

/**
 * Runs the core's play and pause effects on the music provider, one at a time, and reports each result
 * back to the core (playResult) and to the tray (status text). The tray shows the profile's name
 * (`nameOf`); the log only ever gets the profile id, never names.
 */
export class PlayController {
  private chain: Promise<void> = Promise.resolve();
  private newest: Effect | null = null;
  private forceNext = false;
  private overridden = false;

  constructor(
    private readonly provider: MusicProvider,
    private readonly report: (profileId: string, outcome: PlayOutcome) => void,
    private readonly onStatus: (text: string) => void,
    private readonly log: (message: string) => void,
    private readonly nameOf: (profileId: string) => string = (profileId) => profileId,
    /** After each automatic play or pause (not a test play): the switch notification (D45). */
    private readonly onPlayed: (profileId: string, result: PlayResult, quiet: boolean) => void = () => {},
  ) {}

  /**
   * Queue an effect. The returned promise settles when it has finished. One that had to
   * wait is skipped when a newer one came in meanwhile (D62): the core has already moved on from it.
   */
  handle(effect: Effect): Promise<void> {
    this.newest = effect;
    this.chain = this.chain.then(() => {
      if (effect === this.newest) return this.run(effect);
      this.log(`${effect.type} ${effect.profileId}: skipped`);
    });
    return this.chain;
  }

  /**
   * "Resume switching", or the manual-override pause ran out by itself (D57): only after an override.
   * The next play then skips the override check, or music that is still paused would pause it again.
   */
  resume(): boolean {
    if (!this.overridden) return false;
    this.overridden = false;
    this.forceNext = true;
    this.onStatus('Idle');
    return true;
  }

  /**
   * "Keep current music" ended. The user may have picked other music meanwhile, which is expected,
   * so the next play skips the override check (like Resume).
   */
  allowSwitching(): void {
    this.overridden = false;
    this.forceNext = true;
  }

  /**
   * "Test playback" in the settings window (D15: Premium can only be found out by playing).
   * Plays `playlistUri` now, skipping the override check (the user asked for it), queued with the
   * automatic plays. The result goes to the tray and back to the caller, not to the core.
   */
  test(profileId: string, playlistUri: string): Promise<PlayResult> {
    const run = this.chain.then(async () => {
      const result = await this.send(`test play ${profileId}`, () => this.provider.play(playlistUri, { force: true }));
      this.onStatus(statusFor(this.nameOf(profileId), result));
      return result;
    });
    this.chain = run.then(() => undefined);
    return run;
  }

  private async run(effect: Effect): Promise<void> {
    const quiet = effect.type === 'pause';
    const result = await this.send(`${effect.type} ${effect.profileId}`, () => {
      if (effect.type === 'pause') return this.provider.pause(); // "Resume switching" waits for the next play
      const force = this.forceNext;
      this.forceNext = false;
      return this.provider.play(effect.playlistId, { force });
    });
    this.overridden = result.outcome === 'overridden';
    const notOpen = result.outcome === 'failed' && result.reason === 'spotifyNotOpen';
    this.report(effect.profileId, notOpen ? 'notOpen' : result.outcome); // the core tries again later (D64)
    this.onStatus(statusFor(this.nameOf(effect.profileId), result, quiet));
    this.onPlayed(effect.profileId, result, quiet);
  }

  /** Never throws: a provider that does counts as failed. Logs one line, starting with `label`. */
  private async send(label: string, call: () => Promise<PlayResult>): Promise<PlayResult> {
    let result: PlayResult;
    try {
      result = await call();
    } catch (error) {
      result = { outcome: 'failed', reason: 'error', message: String(error) };
    }
    const detail = result.outcome === 'failed' ? ` (${result.reason}: ${result.message})` : '';
    this.log(`${label}: ${result.outcome}${detail}`);
    return result;
  }
}

/** The tray's status line for a play result, or a quiet profile's pause. `profileName` is shown, never logged. */
export function statusFor(profileName: string, result: PlayResult, quiet = false): string {
  if (result.outcome === 'ok') return `${quiet ? QUIET : PLAYING}${profileName}`;
  return result.outcome === 'overridden' ? PAUSED_BY_YOU : FAIL_STATUS[result.reason];
}
