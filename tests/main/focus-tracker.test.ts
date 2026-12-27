import { describe, expect, it } from 'vitest';
import { focusTracker } from '../../src/main/focus/focus-tracker.js';
import type { FocusReading } from '../../src/main/focus/focus-watcher.js';
import type { AppChoice } from '../../src/shared/ipc.js';

const code = (title: string): FocusReading => ({ processName: 'Code.exe', description: 'Visual Studio Code', title });
const EDGE: FocusReading = { processName: 'msedge.exe', description: 'Microsoft Edge', title: 'SECRET page title' };
const WEB_APP: AppChoice = { processName: 'example.com-1A2B3C4D_x!App@msedge.exe', description: 'Example' }; // synthetic

function setup(known: string[] = []) {
  const logs: string[] = [];
  const apps: AppChoice[] = [];
  const core: string[] = [];
  const track = focusTracker({
    switcher: {
      focus: (name) => void core.push(name),
      noFocus: () => void core.push('(none)'),
      focusMark: (name) => (name === 'SearchHost.exe' ? 'ignored' : null),
    },
    isKnown: (key) => known.includes(key),
    onApp: (app) => apps.push(app),
    log: (line) => logs.push(line),
  });
  return { track, logs, apps, core };
}

describe('focusTracker', () => {
  it('passes every reading to the core, but logs and reports an app only when it changes', () => {
    const { track, logs, apps, core } = setup();
    track(code('SECRET one'), null);
    track(code('SECRET two'), null);
    expect(core).toEqual(['Code.exe', 'Code.exe']);
    expect(logs).toEqual(['focus: Code.exe']);
    expect(apps).toEqual([{ processName: 'Code.exe', description: 'Visual Studio Code' }]);
  });

  it('reports the app again after a moment without a focused window', () => {
    const { track, logs, apps, core } = setup();
    track(null, null);
    track(code(''), null);
    track(null, null);
    track(code(''), null);
    expect(core).toEqual(['(none)', 'Code.exe', '(none)', 'Code.exe']);
    expect(logs.filter((l) => l === 'focus: (no focused window)')).toHaveLength(2);
    expect(apps).toHaveLength(2);
  });

  it('marks a neutral window in the log', () => {
    const { track, logs } = setup();
    track({ processName: 'SearchHost.exe', description: '', title: '' }, null);
    expect(logs).toEqual(['focus: SearchHost.exe (ignored)']);
  });

  it('a web app counts as its browser until it is linked or ignored (D56)', () => {
    const unknown = setup();
    unknown.track(EDGE, WEB_APP);
    expect(unknown.core).toEqual(['msedge.exe']);
    expect(unknown.apps).toEqual([WEB_APP]);
    const known = setup([WEB_APP.processName]);
    known.track(EDGE, WEB_APP);
    expect(known.core).toEqual([WEB_APP.processName]);
  });

  it("never logs a title or a web app's address, nor passes a title on with the app", () => {
    const { track, logs, apps } = setup([WEB_APP.processName]);
    track(code('SECRET one'), null);
    track(EDGE, WEB_APP);
    track(EDGE, null);
    expect(logs).toEqual(['focus: Code.exe', 'focus: msedge.exe (web app)', 'focus: msedge.exe']);
    expect(JSON.stringify(apps)).not.toContain('SECRET');
  });
});
