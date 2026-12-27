import type { AppChoice } from '../../shared/ipc.js';
import { cleanAppName } from './app-names.js';

/**
 * The apps focused recently in this session, for the app picker (D27). In memory only: never
 * stored, cleared on quit. Process names and the exe's description only, never window titles.
 */
export class RecentApps {
  private items: AppChoice[] = [];

  constructor(private readonly limit = 20) {}

  /** Moves the app to the front (case-insensitive), keeping at most `limit` apps. */
  record(processName: string, description?: string | null): void {
    const key = processName.toLowerCase();
    const clean = cleanAppName(description);
    const previous = this.items.find((a) => a.processName.toLowerCase() === key);
    const rest = this.items.filter((a) => a.processName.toLowerCase() !== key);
    this.items = [{ processName, description: clean ?? previous?.description ?? null }, ...rest].slice(0, this.limit);
  }

  /** Most recent first. */
  list(): AppChoice[] {
    return this.items.map((a) => ({ ...a }));
  }
}
