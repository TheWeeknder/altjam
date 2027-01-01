import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import type { MetaRepository } from '../data/repositories.js';

const META_KEY = 'spotifyClientId';

export type ClientId = { id: string; source: '.env' | 'saved' };

/**
 * Where the Spotify Client ID comes from (D72): a .env (the repo's in dev, the data folder's when
 * packaged), then the one the user saved in the window, which only the packaged app uses. The
 * Client ID isn't secret in the PKCE flow, but it's still never logged.
 */
export function resolveClientId(where: {
  packaged: boolean;
  repoDir: string;
  dataDir: string;
  meta: Pick<MetaRepository, 'get'>;
}): ClientId | null {
  const file = path.join(where.packaged ? where.dataDir : where.repoDir, '.env');
  const fromEnv = existsSync(file) ? parseClientId(readFileSync(file, 'utf8')) : null;
  if (fromEnv !== null) return { id: fromEnv, source: '.env' };
  const saved = where.packaged ? checkClientId(where.meta.get(META_KEY) ?? '') : null;
  return saved === null ? null : { id: saved, source: 'saved' };
}

export function saveClientId(meta: Pick<MetaRepository, 'set'>, id: string): void {
  meta.set(META_KEY, id);
}

/** SPOTIFY_CLIENT_ID from .env text, or null if it's missing or still the example value. */
export function parseClientId(envText: string): string | null {
  const id = parseEnv(envText)['SPOTIFY_CLIENT_ID']?.trim() ?? '';
  return id === '' || id === 'your-client-id-here' ? null : id;
}

/** A pasted Client ID without the spaces around it, or null if it can't be one. */
export function checkClientId(text: string): string | null {
  const id = text.trim();
  return /^[0-9a-z]{32}$/i.test(id) ? id : null;
}
