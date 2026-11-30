import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { MergeGit } from './change-merge.ts';

const folder = 'prototype/versions';
const text = (value: string) => value.replace(/\r\n/g, '\n').trim();

async function onDisk(checkout: string): Promise<string[]> {
  const dir = join(checkout, folder);
  if (!existsSync(dir)) return [];
  return (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => !entry.isDirectory())
    .map((entry) =>
      `${folder}/${relative(dir, join(entry.parentPath, entry.name))}`.replace(/\\/g, '/'),
    );
}

/**
 * True when the merged checkout's prototype/versions holds something the branch may not bring:
 * another change's record (or any alias a case-folding disk gives it), or, when a studio
 * worktree's agents wrote the branch, approvals or signatures (held, pending or superseded) in the
 * change's own record that differ from main's copy. It compares the files on disk (what every
 * reader sees) with main's commit. Any changed
 * path with `~` and a digit in a name is refused outright: on Windows such a name can stand for
 * another one (PROTOT~2 for prototype), and not the same one in main's checkout as here.
 */
export async function brokenRecords(
  git: MergeGit,
  checkout: string,
  old: string,
  change: string,
  studio: boolean,
): Promise<boolean> {
  const changed = await git(checkout, ['diff', '--no-renames', '--name-only', '-z', old, 'HEAD']);
  if (changed.split('\0').some((name) => /(?:^|\/)[^/]*~\d/.test(name))) return true;
  const own = `${folder}/${change}.json`;
  const held = (
    await git(checkout, ['ls-tree', '-r', '-z', '--name-only', old, '--', `./${folder}`])
  )
    .split('\0')
    .filter(Boolean);
  const disk = await onDisk(checkout);
  const others = (names: string[]) => names.filter((name) => name !== own).sort();
  if (JSON.stringify(others(held)) !== JSON.stringify(others(disk))) return true;
  for (const name of others(disk)) {
    const now = text(await readFile(join(checkout, name), 'utf8'));
    if (now !== text(await git(checkout, ['show', `${old}:./${name}`]))) return true;
  }
  if (!studio) return false;
  try {
    const before = held.includes(own)
      ? JSON.parse(await git(checkout, ['show', `${old}:./${own}`]))
      : undefined;
    const after = disk.includes(own)
      ? JSON.parse(await readFile(join(checkout, own), 'utf8'))
      : undefined;
    const signed = (record?: Record<string, unknown>) => [
      record?.approved,
      record?.pending,
      record?.superseded,
    ];
    return !isDeepStrictEqual(signed(before), signed(after));
  } catch {
    return true;
  }
}
