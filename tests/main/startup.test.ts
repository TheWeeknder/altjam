import { describe, expect, it } from 'vitest';
import { Startup } from '../../src/main/startup.js';

function fakeItems(initial = false, old: { name: string; enabled: boolean }[] = []) {
  let on = initial;
  const calls: boolean[] = [];
  const removed: string[] = [];
  return {
    calls,
    removed,
    items: {
      willLaunch: () => on,
      set: (openAtLogin: boolean) => {
        calls.push(openAtLogin);
        on = openAtLogin;
      },
      oldEntries: () => old,
      remove: (name: string) => void removed.push(name),
    },
  };
}

describe('Startup (D34)', () => {
  it('packaged: shows what Windows will do, and turns it on and off', () => {
    const { items, calls } = fakeItems();
    const startup = new Startup(true, items);
    expect(startup.view()).toEqual({ available: true, on: false });
    expect(startup.set(true)).toEqual({ available: true, on: true });
    expect(startup.set(false)).toEqual({ available: true, on: false });
    expect(calls).toEqual([true, false]);
  });

  it('packaged and already on (for example from an earlier run): shows on', () => {
    expect(new Startup(true, fakeItems(true).items).view()).toEqual({ available: true, on: true });
  });

  it('not packaged: unavailable, never reads or registers anything', () => {
    const { items, calls } = fakeItems(true);
    const startup = new Startup(false, { ...items, willLaunch: () => expect.fail('must not read') });
    expect(startup.view()).toEqual({ available: false, on: false });
    expect(() => startup.set(true)).toThrow(/only in the packaged app/);
    expect(calls).toEqual([]);
  });

  it("takes over from playapp, AltJam's old name (D71): on stays on, off stays off, and the old entry goes", () => {
    const wasOn = fakeItems(false, [{ name: 'old entry', enabled: true }]);
    new Startup(true, wasOn.items).replaceOld();
    expect([wasOn.calls, wasOn.removed]).toEqual([[true], ['old entry']]);

    const wasOff = fakeItems(false, [{ name: 'old entry', enabled: false }]);
    new Startup(true, wasOff.items).replaceOld();
    expect([wasOff.calls, wasOff.removed]).toEqual([[], ['old entry']]);

    const neverThere = fakeItems(true);
    new Startup(true, neverThere.items).replaceOld();
    expect([neverThere.calls, neverThere.removed]).toEqual([[], []]);

    const dev = fakeItems(false, [{ name: 'old entry', enabled: true }]);
    new Startup(false, dev.items).replaceOld();
    expect([dev.calls, dev.removed]).toEqual([[], []]);
  });
});
