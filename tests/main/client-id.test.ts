import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkClientId, parseClientId, resolveClientId, saveClientId } from '../../src/main/config/client-id.js';

// synthetic IDs
const REPO_ID = 'repo0000000000000000000000000001';
const DATA_ID = 'data0000000000000000000000000002';
const SAVED_ID = 'saved000000000000000000000000003';

let root: string;
let where: { repoDir: string; dataDir: string };
let values: Map<string, string>;
const meta = { get: (key: string) => values.get(key) ?? null, set: (key: string, value: string) => void values.set(key, value) };

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'altjam-client-id-'));
  where = { repoDir: path.join(root, 'repo'), dataDir: path.join(root, 'data') };
  for (const dir of Object.values(where)) mkdirSync(dir, { recursive: true });
  values = new Map();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const env = (dir: string, id: string) => writeFileSync(path.join(dir, '.env'), `SPOTIFY_CLIENT_ID=${id}\n`);
const resolve = (packaged: boolean) => resolveClientId({ packaged, ...where, meta });

describe('parseClientId', () => {
  it('reads the Client ID from .env text, ignoring the example value', () => {
    expect(parseClientId('SPOTIFY_CLIENT_ID=abc123\n')).toBe('abc123');
    expect(parseClientId('SPOTIFY_CLIENT_ID=your-client-id-here\n')).toBeNull();
    expect(parseClientId('SPOTIFY_CLIENT_ID= \n')).toBeNull();
    expect(parseClientId('OTHER=1\n')).toBeNull();
  });
});

describe('checkClientId (D72)', () => {
  it('takes 32 letters and numbers, without the spaces around them', () => {
    expect(checkClientId(SAVED_ID)).toBe(SAVED_ID);
    expect(checkClientId(`  ${SAVED_ID}\n`)).toBe(SAVED_ID);
  });

  it.each(['', '   ', SAVED_ID.slice(1), `${SAVED_ID}0`, `${SAVED_ID.slice(0, 16)} ${SAVED_ID.slice(17)}`, `${SAVED_ID.slice(1)}-`, 'https://developer.spotify.com/dashboard'])(
    'refuses %j',
    (text) => expect(checkClientId(text)).toBeNull(),
  );
});

describe('resolveClientId (D72)', () => {
  it("dev: the repo's .env only, never the saved ID", () => {
    saveClientId(meta, SAVED_ID);
    expect(resolve(false)).toBeNull();
    env(where.repoDir, REPO_ID);
    expect(resolve(false)).toEqual({ id: REPO_ID, source: '.env' });
  });

  it("packaged: the saved ID (the repo's .env isn't read)", () => {
    env(where.repoDir, REPO_ID);
    expect(resolve(true)).toBeNull();
    saveClientId(meta, SAVED_ID);
    expect(resolve(true)).toEqual({ id: SAVED_ID, source: 'saved' });
  });

  it('packaged: a .env in the data folder beats the saved ID, unless it has the example value', () => {
    saveClientId(meta, SAVED_ID);
    env(where.dataDir, DATA_ID);
    expect(resolve(true)).toEqual({ id: DATA_ID, source: '.env' });
    env(where.dataDir, 'your-client-id-here');
    expect(resolve(true)).toEqual({ id: SAVED_ID, source: 'saved' });
  });

  it('packaged: a saved value that is no Client ID counts as missing', () => {
    values.set('spotifyClientId', 'broken');
    expect(resolve(true)).toBeNull();
  });
});
