import { lstatSync, readFileSync } from 'node:fs';
import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SnapshotReport } from './report.ts';
import { sha256, sha256Pattern } from './snapshot-hashes.ts';

export type ReportScene = SnapshotReport['scenes'][number];
export const shotStem = (key: string) => key.replace(/[^\w-]+/g, '-');
export const shotName = (scene: string, look: string) => `${shotStem(scene)}.${look}.png`;

/** Ordinary paths with exactly one hash for every look. */
export function boundShots(commit: string, scene: ReportScene) {
  const { screenshots, screenshotHashes } = scene;
  if (!screenshots || !screenshotHashes) return;
  const looks = Object.keys(screenshots);
  if (!looks.length || looks.length !== Object.keys(screenshotHashes).length) return;
  const entries = looks.map((look) => ({
    name: shotName(scene.key, look),
    hash: screenshotHashes[look],
    look,
  }));
  if (
    entries.some(
      ({ name, hash, look }) =>
        !/^[\w.-]+\.png$/.test(name) ||
        typeof hash !== 'string' ||
        !sha256Pattern.test(hash) ||
        screenshots[look] !== `${commit}/${name}`,
    )
  )
    return;
  return entries;
}

export async function hashShots(out: string, commit: string, scene: ReportScene) {
  try {
    const entries = await Promise.all(
      Object.entries(scene.screenshots).map(async ([look, path]) => {
        const name = shotName(scene.key, look);
        if (!/^[\w.-]+\.png$/.test(name) || path !== `${commit}/${name}`) throw new Error();
        const file = join(out, name);
        if (!(await lstat(file)).isFile()) throw new Error();
        return [look, sha256(await readFile(file))] as const;
      }),
    );
    if (entries.length) return Object.fromEntries(entries);
  } catch {
    // A missing or unreadable screenshot carries no reusable evidence.
  }
}

/** Write the bytes that were verified, so a file changing after the read cannot change the copy. */
export async function copyShots(
  from: string,
  to: string,
  entries: NonNullable<ReturnType<typeof boundShots>>,
): Promise<boolean> {
  const written: string[] = [];
  try {
    if (!(await lstat(from)).isDirectory()) return false;
    for (const { name, hash } of entries) {
      const file = join(from, name);
      if (!(await lstat(file)).isFile()) throw new Error();
      const bytes = await readFile(file);
      if (sha256(bytes) !== hash) throw new Error();
      const destination = join(to, name);
      await writeFile(destination, bytes, { flag: 'wx' });
      written.push(destination);
    }
    return true;
  } catch {
    for (const file of written) await rm(file, { force: true });
    return false;
  }
}

export function shotsMatch(dir: string, entries: NonNullable<ReturnType<typeof boundShots>>) {
  if (!lstatSync(dir).isDirectory()) return false;
  return entries.every(({ name, hash }) => {
    const file = join(dir, name);
    return lstatSync(file).isFile() && sha256(readFileSync(file)) === hash;
  });
}
