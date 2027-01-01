import type { StartupView } from '../shared/ipc.js';
import { ValidationError } from './data/validation.js';

/** Electron's login-item calls, passed in so this can be tested without Electron. */
export type LoginItems = {
  /** `executableWillLaunchAtLogin`: on, and not turned off in Task Manager or Windows Settings. */
  willLaunch: () => boolean;
  set: (openAtLogin: boolean) => void;
  /** The entries for playapp.exe, AltJam's old name (D71), and a way to remove one. */
  oldEntries: () => { name: string; enabled: boolean }[];
  remove: (name: string) => void;
};

/**
 * "Start AltJam when I sign in to Windows" (D34). Stored only in Windows' own startup list,
 * never in the database. Only the packaged app can register: `npm start` runs electron.exe from
 * the repo, which must never start at login.
 */
export class Startup {
  constructor(
    private readonly packaged: boolean,
    private readonly items: LoginItems,
  ) {}

  view(): StartupView {
    return this.packaged ? { available: true, on: this.items.willLaunch() } : { available: false, on: false };
  }

  /** Takes over from playapp (D71), whose program the update has removed: still on if it was on. */
  replaceOld(): void {
    if (!this.packaged) return;
    const old = this.items.oldEntries();
    for (const { name } of old) this.items.remove(name); // first: AltJam's own entry can have the same name
    if (old.some((entry) => entry.enabled)) this.items.set(true);
  }

  set(on: boolean): StartupView {
    if (!this.packaged) throw new ValidationError('unavailable', 'Starting with Windows works only in the packaged app.');
    this.items.set(on);
    return this.view();
  }
}
