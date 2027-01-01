import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database.js';
import { moveOldData } from '../../src/main/old-name.js';

let root: string;
let oldDir: string;
let dataDir: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'altjam-old-name-'));
  oldDir = path.join(root, 'playapp');
  dataDir = path.join(root, 'altjam');
  mkdirSync(dataDir); // as Electron does before the app's code runs
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function fill(dir: string, ...files: string[]): void {
  mkdirSync(dir, { recursive: true });
  for (const file of files) writeFileSync(path.join(dir, file), `old ${file}`);
}

describe("playapp's data becomes AltJam's (D71)", () => {
  it('moves the whole folder and gives the files the new name', () => {
    fill(oldDir, 'playapp.db', 'playapp.db-wal', 'playapp.db-shm', 'playapp.db.bak-v3', 'playapp.log', 'spotify-tokens.bin', 'Local State');
    expect(moveOldData(dataDir)).toBe(true);
    expect(readdirSync(root)).toEqual(['altjam']);
    expect(readdirSync(dataDir).sort()).toEqual(
      ['Local State', 'altjam.db', 'altjam.db-shm', 'altjam.db-wal', 'altjam.db.bak-v3', 'altjam.log', 'spotify-tokens.bin'].sort(),
    );
    expect(readFileSync(path.join(dataDir, 'altjam.db'), 'utf8')).toBe('old playapp.db');
  });

  it('a new user: nothing to move', () => {
    expect(moveOldData(dataDir)).toBe(false);
    expect(readdirSync(dataDir)).toEqual([]);
  });

  it("never replaces AltJam's own data", () => {
    fill(oldDir, 'playapp.db');
    fill(dataDir, 'altjam.db');
    expect(moveOldData(dataDir)).toBe(false);
    expect(readFileSync(path.join(dataDir, 'altjam.db'), 'utf8')).toBe('old altjam.db');
    expect(readdirSync(oldDir)).toEqual(['playapp.db']);
  });

  it("finishes a move that was stopped between two files", () => {
    fill(dataDir, 'altjam.db', 'playapp.db-wal', 'playapp.log');
    expect(moveOldData(dataDir)).toBe(false);
    expect(readdirSync(dataDir).sort()).toEqual(['altjam.db', 'altjam.db-wal', 'altjam.log']);
  });

  it('while playapp is open: throws, moves nothing, and works once playapp is closed', () => {
    mkdirSync(oldDir);
    const db = Db.open(path.join(oldDir, 'playapp.db'));
    expect(() => moveOldData(dataDir)).toThrow(/EPERM|EBUSY/);
    expect(readdirSync(oldDir)).toContain('playapp.db');
    db.close();
    mkdirSync(dataDir, { recursive: true }); // the next start: Electron makes it again
    expect(moveOldData(dataDir)).toBe(true);
    Db.open(path.join(dataDir, 'altjam.db')).close();
  });

  it('a new folder with other files in it: throws instead of deleting them', () => {
    fill(oldDir, 'playapp.db');
    fill(dataDir, 'something.txt');
    expect(() => moveOldData(dataDir)).toThrow(/ENOTEMPTY/);
    expect(readdirSync(dataDir)).toEqual(['something.txt']);
  });
});
