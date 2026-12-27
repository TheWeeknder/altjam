import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** Written into dist/ by scripts/write-client-id.mjs for installer builds only, never committed. */
export const BUILT_IN_FILE = 'client-id.json';

export type ClientId = { id: string; source: '.env' | 'built in' };

/**
 * Where the Spotify Client ID comes from (D36). Dev: the repo's .env only. Packaged: a .env in
 * the data folder (so it can override), then the one built into the installer. null = mock mode.
 * The Client ID isn't secret in the PKCE flow, but it's still never logged.
 */
export function resolveClientId(where: {
  packaged: boolean;
  repoDir: string;
  dataDir: string;
  distDir: string;
}): ClientId | null {
  const fromEnv = readEnv(path.join(where.packaged ? where.dataDir : where.repoDir, '.env'));
  if (fromEnv !== null) return { id: fromEnv, source: '.env' };
  if (!where.packaged) return null;
  const builtIn = readBuiltIn(path.join(where.distDir, BUILT_IN_FILE));
  return builtIn === null ? null : { id: builtIn, source: 'built in' };
}

/** SPOTIFY_CLIENT_ID from .env text, or null if it's missing or still the example value. */
export function parseClientId(envText: string): string | null {
  return usable(parseEnv(envText)['SPOTIFY_CLIENT_ID']);
}

/** The ID, trimmed, or null for a blank, the example value or anything that isn't text. */
function usable(id: unknown): string | null {
  const text = typeof id === 'string' ? id.trim() : '';
  return text === '' || text === 'your-client-id-here' ? null : text;
}

function readEnv(file: string): string | null {
  return existsSync(file) ? parseClientId(readFileSync(file, 'utf8')) : null;
}

/** `{ "clientId": "<id>" }`; anything else counts as missing. */
function readBuiltIn(file: string): string | null {
  if (!existsSync(file)) return null;
  try {
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return typeof data === 'object' && data !== null && 'clientId' in data ? usable(data.clientId) : null;
  } catch {
    return null;
  }
}
