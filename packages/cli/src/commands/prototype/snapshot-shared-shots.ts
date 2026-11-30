// The shots a worktree's snapshot leaves for the main checkout. After a full, passing, saved-work
// snapshot, each PNG is linked into `<common git dir>/ape-validation/shots/<sha256 of report.json>/`:
// the folder is named by the exact bytes of the report that will be committed, so only that report
// can find it, and every reader hash-checks every byte. It outlives the worktree.
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { copyFile, link, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { checkoutRoot } from '../ui/command-environment.ts';
import type { SnapshotReport } from './report.ts';
import { snapshotsDir } from './report.ts';
import { sha256 } from './snapshot-hashes.ts';
import { boundShots, shotsMatch } from './snapshot-shots.ts';
import { gitFolders } from './snapshot-slots.ts';

/** How many shot folders are kept, the newest by modification time. */
export const KEPT = 20;

export const sharedShotsDir = (root: string) =>
  join(gitFolders(root).common, 'ape-validation', 'shots');

/** A folder every level of which, from `floor` down, is a real directory: no link, no junction. */
export function plainDirectory(path: string, floor: string): boolean {
  try {
    const rest = path.slice(floor.length).split(sep).filter(Boolean);
    let at = floor;
    if (!path.startsWith(floor)) return false;
    for (const part of rest) {
      at = join(at, part);
      const stat = lstatSync(at);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Newest first; the rest are removed. Run at the start of each worktree snapshot. */
export async function pruneShots(root: string, keep = KEPT): Promise<void> {
  try {
    const base = sharedShotsDir(root);
    const floor = dirname(dirname(base));
    // A link anywhere from the Git folder down is refused: nothing outside it is ever removed.
    if (!plainDirectory(base, floor)) return;
    const folders = readdirSync(base)
      .filter((name) => plainDirectory(join(base, name), floor))
      .map((name) => ({ name, at: statSync(join(base, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    for (const { name } of folders.slice(keep))
      await rm(join(base, name), { recursive: true, force: true });
  } catch {
    // No folder yet, or one that cannot be read: nothing to prune.
  }
}

/** The sources a scene's shots may be copied from, in the order tried (each is hash-checked). */
export function shotSources(root: string, from: string, reportHash: string): string[] {
  const own = join(snapshotsDir(root), from);
  const sources = plainDirectory(own, root) ? [own] : [];
  try {
    const main = checkoutRoot(root, 'main');
    if (realpathSync.native(main) !== realpathSync.native(root)) {
      const folder = join(snapshotsDir(main), from);
      if (plainDirectory(folder, main)) sources.push(folder);
    }
  } catch {
    // No main checkout to read from.
  }
  try {
    const base = sharedShotsDir(root);
    const folder = join(base, reportHash);
    if (/^[a-f0-9]{64}$/.test(reportHash) && plainDirectory(folder, dirname(dirname(base)))) {
      sources.push(folder);
    }
  } catch {
    // Not a Git checkout.
  }
  return sources;
}

type Entries = NonNullable<ReturnType<typeof boundShots>>;

/** Every scene's shots, bound to the report's hashes; undefined when one scene has none. */
function reportShots(report: SnapshotReport): Entries | undefined {
  const all: Entries = [];
  for (const scene of report.scenes) {
    const shots = boundShots(report.commit, scene);
    if (!shots) return;
    all.push(...shots);
  }
  return all.length ? all : undefined;
}

async function stage(from: string, to: string) {
  try {
    await link(from, to);
  } catch {
    // A worktree can be on another disk.
    await rm(to, { force: true });
    await copyFile(from, to);
  }
}

const whole = (folder: string, entries: Entries) => {
  try {
    return shotsMatch(folder, entries);
  } catch {
    return false;
  }
};

/**
 * Share a finished snapshot's shots. Only a full run with no problem, taken over saved work, is
 * shared; the folder appears whole by one rename, and a loser of a race removes its own.
 */
export async function shareShots(root: string, folder: string, report: SnapshotReport) {
  if (report.problems.length || report.dirty !== false || report.scene !== undefined) return;
  const entries = reportShots(report);
  if (!entries) return;
  const bytes = await readFile(join(folder, 'report.json')).catch(() => undefined);
  if (!bytes) return;
  const base = sharedShotsDir(root);
  const target = join(base, sha256(bytes));
  const temporary = join(base, `.tmp-${randomUUID()}`);
  try {
    await mkdir(temporary, { recursive: true });
    if (!plainDirectory(temporary, dirname(dirname(base)))) return;
    if (existsSync(target) && whole(target, entries)) return;
    for (const { name } of entries) await stage(join(folder, name), join(temporary, name));
    if (!whole(temporary, entries)) return;
    if (existsSync(target) && !whole(target, entries))
      await rm(target, { recursive: true, force: true });
    await rename(temporary, target).catch(() => undefined);
  } catch {
    // Sharing is a courtesy: the run's own files are already published.
  } finally {
    await rm(temporary, { recursive: true, force: true }).catch(() => undefined);
  }
}
