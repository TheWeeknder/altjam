import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/main/core/config.js';
import type { Input } from '../../src/main/core/types.js';
import { focus } from './fixtures/build.js';
import { TEST_PROFILES } from './helpers/profiles.js';
import { run, startPlaying, tick } from './helpers/run.js';

// synthetic: 'calls' is a quiet profile, so its apps pause the music (D65).
const profiles = [...TEST_PROFILES, { id: 'calls', playlistId: null, apps: ['Zoom.exe'] }];
const config = createConfig({ profiles }); // enter 10 s, leave 60 s, override 300 s
const at = (timestamp: number, app: string) => focus(timestamp, app, '<redacted>');
const PAUSE = { type: 'pause', profileId: 'calls' };
const FOCUS = { type: 'play', profileId: 'focus', playlistId: 'pl-focus' };

/** "focus" plays, Zoom comes to the front at 0 and the music pauses at 60 000. */
const inCall = () => run(config, [at(0, 'Zoom.exe'), tick(60_000)], startPlaying(config, 'Code.exe'));

describe('quiet profiles (D65)', () => {
  it('pause after the normal wait, once', () => {
    const { effects } = run(config, [at(0, 'Zoom.exe'), tick(59_999), tick(60_000), at(70_000, 'Zoom.exe'), tick(500_000)], startPlaying(config, 'Code.exe'));
    expect(effects).toEqual([{ ...PAUSE, at: 60_000 }]);
  });

  it('a quick look at the app pauses nothing', () => {
    const { effects } = run(config, [at(0, 'Zoom.exe'), at(5_000, 'Code.exe'), tick(500_000)], startPlaying(config, 'Code.exe'));
    expect(effects).toEqual([]);
  });

  it('the next app with a playlist starts it after the enter dwell, also the one that played before', () => {
    const { effects } = run(config, [at(100_000, 'Code.exe'), tick(109_999), tick(110_000)], inCall().state);
    expect(effects).toEqual([{ ...FOCUS, at: 110_000 }]);
  });

  it('an unlinked app or the desktop sends nothing', () => {
    const { effects } = run(config, [at(100_000, 'Notepad.exe'), focus(200_000, 'explorer.exe', ''), tick(900_000)], inCall().state);
    expect(effects).toEqual([]);
  });

  it('coming back to it pauses again, for music that was started meanwhile', () => {
    const { effects } = run(config, [at(100_000, 'Notepad.exe'), at(200_000, 'Zoom.exe'), tick(210_000)], inCall().state);
    expect(effects).toEqual([{ ...PAUSE, at: 210_000 }]);
  });

  it('a neutral window, such as Spotify, does not count as leaving', () => {
    const { effects } = run(config, [at(100_000, 'Spotify.exe'), at(110_000, 'Zoom.exe'), tick(500_000)], inCall().state);
    expect(effects).toEqual([]);
  });

  it.each<[string, Input]>([
    ['Keep current music', { kind: 'hold', durationMs: null, timestamp: 1_000 }],
    ['a manual override', { kind: 'manualOverride', timestamp: 1_000 }],
  ])('%s stops it', (_, input) => {
    const { effects } = run(config, [at(0, 'Zoom.exe'), input, tick(200_000)], startPlaying(config, 'Code.exe'));
    expect(effects).toEqual([]);
  });

  it('turned on or off while its app is in front: the change follows after the enter dwell', () => {
    const turned = (playlistId: string | null) =>
      createConfig({ profiles: TEST_PROFILES.map((p) => (p.id === 'focus' ? { ...p, playlistId } : p)) });
    const on = run(turned(null), [{ kind: 'configChanged', timestamp: 0 }, tick(10_000)], startPlaying(config, 'Code.exe'));
    expect(on.effects).toEqual([{ type: 'pause', profileId: 'focus', at: 10_000 }]);
    const off = run(turned('pl-focus'), [{ kind: 'configChanged', timestamp: 20_000 }, tick(30_000)], on.state);
    expect(off.effects).toEqual([{ ...FOCUS, at: 30_000 }]);
  });
});
