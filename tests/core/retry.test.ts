import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/main/core/config.js';
import { RETRY_MS } from '../../src/main/core/step.js';
import type { Input, State } from '../../src/main/core/types.js';
import { focus } from './fixtures/build.js';
import { TEST_PROFILES } from './helpers/profiles.js';
import { run, tick } from './helpers/run.js';

// synthetic: Spotify isn't open, so each play comes back as 'notOpen' (D64).
const config = createConfig({ profiles: TEST_PROFILES }); // enter 10 s, leave 60 s, override 300 s
const notOpen = (timestamp: number): Input => ({ kind: 'playResult', profileId: 'focus', outcome: 'notOpen', timestamp });
const code = (timestamp: number) => focus(timestamp, 'Code.exe', '<redacted>');

/** Code focused at 0, "focus" played at 10 000 and came back at 10 000: the first retry is due at 25 000. */
const FAILED: Input[] = [code(0), tick(10_000), notOpen(10_000)];
const waiting = (): State => run(config, FAILED).state;

describe("retry when Spotify wasn't open (D64)", () => {
  it('tries again after 15 s, 30 s, 1, 2 and 4 minutes, and then stops', () => {
    const inputs: Input[] = [...FAILED];
    const due: number[] = [];
    let at = 10_000;
    for (const wait of RETRY_MS) {
      at += wait;
      due.push(at);
      inputs.push(tick(at - 1), tick(at), notOpen(at));
    }
    const { state, effects } = run(config, [...inputs, tick(at + 3_600_000)]);
    expect(RETRY_MS).toEqual([15_000, 30_000, 60_000, 120_000, 240_000]);
    expect(effects.map((e) => e.at)).toEqual([10_000, ...due]);
    expect(state.nextDeadline).toBeNull();

    // A new focus tries again after the normal dwell, with all its retries.
    const later = run(config, [code(5_000_000), tick(5_010_000), notOpen(5_010_000)], state);
    expect(later.effects.map((e) => e.at)).toEqual([5_010_000]);
    expect(later.state.nextDeadline).toBe(5_025_000);
  });

  it('stops once a retry works', () => {
    const { state, effects } = run(
      config,
      [tick(25_000), { kind: 'playResult', profileId: 'focus', outcome: 'ok', timestamp: 25_500 }, tick(3_600_000)],
      waiting(),
    );
    expect(effects.map((e) => e.at)).toEqual([25_000]);
    expect(state.currentProfileId).toBe('focus');
  });

  it('a neutral window, such as Spotify itself, does not stop it', () => {
    const { effects } = run(config, [focus(12_000, 'Spotify.exe', '<redacted>'), tick(25_000)], waiting());
    expect(effects.map((e) => e.at)).toEqual([25_000]);
  });

  it('back to a linked app: the normal dwell, never later than without a retry', () => {
    const { state } = run(config, [tick(25_000), notOpen(25_000)], waiting()); // the next retry is at 55 000
    const { effects } = run(config, [code(30_000), tick(39_999), tick(40_000)], state);
    expect(effects.map((e) => e.at)).toEqual([40_000]);
  });

  it('back to a linked app just before a retry: the retry keeps its time', () => {
    const { effects } = run(config, [code(24_000), tick(25_000)], waiting());
    expect(effects.map((e) => e.at)).toEqual([25_000]);
  });

  it.each<[string, Input]>([
    ['an unlinked app', focus(12_000, 'Notepad.exe', '<redacted>')],
    ['Keep current music', { kind: 'hold', durationMs: null, timestamp: 12_000 }],
    ['a manual override', { kind: 'manualOverride', timestamp: 12_000 }],
    ['the lock screen', focus(12_000, 'LockApp.exe', '<redacted>')],
  ])('%s stops it', (_, input) => {
    const { effects } = run(config, [input, tick(200_000)], waiting());
    expect(effects).toEqual([]);
  });

  it('another profile takes over, with its own dwell', () => {
    const { effects } = run(config, [focus(12_000, 'Slack.exe', '<redacted>'), tick(22_000), tick(200_000)], waiting());
    expect(effects.map((e) => [e.profileId, e.at])).toEqual([['productivity', 22_000]]);
  });

  it.each<[string, Input]>([
    ['the app is no longer in front', focus(10_000, 'Notepad.exe', '<redacted>')],
    ['Keep current music is on', { kind: 'hold', durationMs: null, timestamp: 10_000 }],
    ['the PC is locked', focus(10_000, 'LockApp.exe', '<redacted>')],
  ])('no retry when the result comes back while %s', (_, input) => {
    const { state } = run(config, [code(0), tick(10_000), input, notOpen(10_500)]);
    expect(state.candidate).toBeNull();
  });
});
