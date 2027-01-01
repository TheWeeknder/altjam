import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import path from 'node:path';

/**
 * AltJam was called playapp until 0.6.0 (D71). On the first start after the update, playapp's data
 * folder, next to AltJam's, becomes AltJam's: the whole folder, because its "Local State" has the key
 * for the saved sign-in. Returns whether it moved. Must run before anything opens the folder, and
 * before the log, so that AltJam's own folder is still empty. Throws while playapp is open, with
 * nothing moved. If it's stopped between two files, the next start does the rest.
 */
export function moveOldData(dataDir: string): boolean {
  const oldDir = path.join(path.dirname(dataDir), 'playapp');
  const move = existsSync(path.join(oldDir, 'playapp.db')) && !existsSync(path.join(dataDir, 'altjam.db'));
  if (move) {
    rmdirSync(dataDir); // Electron has made it already; this only ever removes an empty folder
    renameSync(oldDir, dataDir);
  }
  for (const name of readdirSync(dataDir)) {
    if (!name.startsWith('playapp.')) continue; // playapp.db with its -wal, -shm and backups, and the log
    renameSync(path.join(dataDir, name), path.join(dataDir, name.replace('playapp', 'altjam')));
  }
  return move;
}
