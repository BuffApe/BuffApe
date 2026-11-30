import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';
import { writeMigrationFile } from '@buffcore/db';
import type { MigrationWrite } from './migration-file.ts';

/** Walk from each verified cwd. Replacing its pathname cannot redirect the next write. */
function enterFolder({ checkout, parts }: MigrationWrite): boolean {
  let expected = checkout;
  if (relative(expected, realpathSync.native('.'))) return false;
  for (const part of parts) {
    try {
      mkdirSync(part);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    if (!lstatSync(part).isDirectory()) return false;
    process.chdir(part);
    expected = join(expected, part);
    if (relative(expected, realpathSync.native('.'))) return false;
  }
  return true;
}

// The only input is from the Studio parent. No product code or settings are loaded here.
process.once('message', async (input: MigrationWrite) => {
  let result: string | null = null;
  try {
    result = enterFolder(input)
      ? ((await writeMigrationFile('.', input.name, input.sql)) ?? null)
      : 'outside';
  } catch {
    // Keep raw filesystem errors inside the writer.
  }
  process.send?.(result ?? false, () => process.disconnect?.());
});
