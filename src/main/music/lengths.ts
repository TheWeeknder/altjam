/**
 * Playlist lengths for the picker (D44): read from Spotify 2 playlists at a time, only for
 * playlists in the last list, kept in memory until the next list, sign-out or quit.
 */
import { limiter } from './limit.js';

const MAX_AT_ONCE = 2;

export class PlaylistLengths {
  private known = new Set<string>();
  private cache = new Map<string, Promise<number | null>>();
  private readonly limited = limiter(MAX_AT_ONCE);

  constructor(private readonly read: (uri: string) => Promise<number | null>) {}

  /** After each playlist list: only these may be read, and earlier lengths are dropped. */
  remember(uris: readonly string[]): void {
    this.known = new Set(uris);
    this.cache = new Map();
  }

  /** The length in ms, or null when unknown or not in the last list. Never throws. */
  get(uri: string): Promise<number | null> {
    if (!this.known.has(uri)) return Promise.resolve(null);
    const cached = this.cache.get(uri);
    if (cached !== undefined) return cached;
    const result = this.limited(() => this.read(uri)).catch(() => null);
    this.cache.set(uri, result);
    return result;
  }
}
