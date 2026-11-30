import { randomUUID } from 'node:crypto';
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { mkdir, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { t } from './messages.ts';

export const SNAPSHOT_TIMEOUT_MS = 30 * 60 * 1000;
const SNAPSHOT_HEARTBEAT_MS = 60_000;
export const SNAPSHOT_OWNER_MAX_AGE_MS = 10 * SNAPSHOT_HEARTBEAT_MS;

export const snapshotRunFolder = (dir: string, commit: string, id: string) =>
  join(dir, `${commit}.run-${id}.${process.pid}`);

const runName = /^(.+)\.run-([a-f0-9-]{36})(?:\.(\d+))?$/;
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};

type RunFolder = { entry: string; id: string; pid: string | undefined };

function liveRun(dir: string, run: RunFolder): boolean {
  if (!run.pid) return false;
  // The writer's heartbeat refreshes this directory even when only nested scene files change.
  const modified = statSync(join(dir, run.entry), { throwIfNoEntry: false })?.mtimeMs;
  return (
    modified !== undefined &&
    Date.now() - modified < SNAPSHOT_OWNER_MAX_AGE_MS &&
    alive(Number(run.pid))
  );
}

function removeOwner(folder: string) {
  try {
    rmdirSync(folder);
  } catch {
    // A held or already removed marker can be left to the next acquisition.
  }
}

/** Declare ownership before looking for contenders. Overlapping starts may both run fresh. */
export async function takeProgressSlot(dir: string): Promise<(() => void) | undefined> {
  const parent = dirname(dir);
  const slot = basename(dir);
  const owner = snapshotRunFolder(parent, slot, randomUUID());
  try {
    await mkdir(parent, { recursive: true });
    await mkdir(owner);
  } catch {
    return;
  }
  let held = false;
  try {
    for (const entry of readdirSync(parent)) {
      const match = runName.exec(entry);
      if (match?.[1] !== slot || entry === basename(owner)) continue;
      // A live PID can still be writing even after a long pause. Prefer a fresh run on contention.
      if (match[3] && alive(Number(match[3]))) return;
      removeOwner(join(parent, entry));
    }
    held = true;
    return () => removeOwner(owner);
  } catch {
    return undefined;
  } finally {
    if (!held) removeOwner(owner);
  }
}

/** A report's date orders completed snapshots, independently of directory enumeration order. */
function snapshotDate(folder: string): number | undefined {
  try {
    const date = JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8'))?.createdAt;
    const time = typeof date === 'string' ? Date.parse(date) : Number.NaN;
    return Number.isFinite(time) ? time : undefined;
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
}

function restoreNewest(dir: string, commit: string, runs: RunFolder[]): void {
  const destination = join(dir, commit);
  if (snapshotDate(destination) !== undefined) return;
  const backups = runs.flatMap(({ entry }) => {
    const path = join(dir, entry, 'previous');
    const at = snapshotDate(path);
    return at === undefined ? [] : [{ path, at }];
  });
  const newest = backups.sort((a, b) => b.at - a.at)[0];
  if (!newest) return;
  try {
    renameSync(newest.path, destination);
  } catch (error) {
    // A concurrent reader/publisher may already have installed a complete snapshot.
    if (snapshotDate(destination) === undefined) throw error;
  }
}

const told = new Set<string>();
/** A folder a program still holds open: said once, in plain words, and the run goes on. */
function folderHeld(folder: string): void {
  if (told.has(folder)) return;
  told.add(folder);
  process.stderr.write(`${t('prototype.folderHeld', { folder })}\n`);
}

/** Defer live commits; restore stranded snapshots before cleaning abandoned run folders. */
export function recoverSnapshots(dir: string, stoppedId?: string): void {
  let entries: string[];
  try {
    entries = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(); // Timestamp ties retain this run-folder order.
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  const commits = new Map<string, RunFolder[]>();
  for (const entry of entries) {
    const run = runName.exec(entry);
    if (!run) continue;
    const commit = run[1] as string;
    const runs = commits.get(commit) ?? [];
    runs.push({ entry, id: run[2] as string, pid: run[3] });
    commits.set(commit, runs);
  }
  // Finish every restore and report read before deleting any commit's backups.
  const restored = [...commits]
    .filter(([, runs]) => !runs.some((run) => run.id !== stoppedId && liveRun(dir, run)))
    .map(([commit, runs]) => {
      restoreNewest(dir, commit, runs);
      return { runs, complete: snapshotDate(join(dir, commit)) !== undefined };
    });
  for (const { runs, complete } of restored) {
    for (const run of runs) {
      const privateDir = join(dir, run.entry);
      // Unknown backups remain recoverable if no complete report could be selected.
      if (!complete && existsSync(join(privateDir, 'previous'))) continue;
      // Liveness was checked before restoration could refresh a stale folder's mtime. A folder that
      // cannot be removed now (Windows holds a file, a scan, EPERM under load) stays: it is git-
      // ignored and never read, the next recovery removes it, and it never changes a run's result.
      try {
        rmSync(privateDir, { recursive: true, force: true });
      } catch {
        folderHeld(run.entry);
      }
    }
  }
}

/**
 * Recovery at the start of a run: it never fails or blocks the run. A folder that cannot be moved or
 * removed now (a dev server's file watcher holds it open on Windows) is left for the next recovery,
 * and named once. The run writes into its own uniquely named folder, so it does not need it.
 */
export function recoverForRun(dir: string, stoppedId?: string): void {
  try {
    recoverSnapshots(dir, stoppedId);
  } catch (error) {
    const path = (error as { path?: unknown }).path;
    const entry = typeof path === 'string' ? relative(dir, path).split(sep)[0] : undefined;
    folderHeld(entry || basename(dir));
  }
}

/** HEAD may move during startup; the child's unique id still names only its own folders. */
export async function cleanSnapshotChild(dir: string, id: string): Promise<void> {
  recoverSnapshots(dir, id);
}

const HELD = new Set(['EBUSY', 'EPERM', 'EACCES']);
const EXISTS = new Set(['ENOTEMPTY', 'EEXIST']);
const PUBLISH_TRIES = 5;
const PUBLISH_WAIT_MS = 150;
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** One rename; a program holding the folder open is waited out briefly (a few tries), then named. */
function renameHeld(from: string, to: string, folder: string, missingOk = false): void {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (missingOk && code === 'ENOENT') return;
      // The commit's folder is still there and cannot be replaced: waiting does not help.
      if (EXISTS.has(code)) throw new Error(t('prototype.folderExists', { folder }));
      if (!HELD.has(code)) throw error;
      if (attempt >= PUBLISH_TRIES) throw new Error(t('prototype.folderHeldPublish', { folder }));
      pause(PUBLISH_WAIT_MS);
    }
  }
}

function renameIfPresent(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** Publish only a whole snapshot. The old folder stays recoverable until the new rename succeeds. */
export async function inSnapshotFolder<T>(
  dir: string,
  commit: string,
  id: string = randomUUID(),
  write: (out: string) => Promise<T>,
  check?: () => void,
): Promise<T> {
  recoverForRun(dir);
  await mkdir(dir, { recursive: true });
  const privateDir = snapshotRunFolder(dir, commit, id);
  await mkdir(privateDir);
  const heartbeat = setInterval(() => {
    const now = new Date();
    return utimes(privateDir, now, now).catch(() => {});
  }, SNAPSHOT_HEARTBEAT_MS).unref();
  try {
    // Even report/data files in an interrupted run must stay out of a product's Git status.
    await writeFile(join(privateDir, '.gitignore'), '*\n');
    const fresh = join(privateDir, 'snapshot');
    await mkdir(fresh);
    const result = await write(fresh);
    check?.();
    const destination = join(dir, commit);
    renameHeld(destination, join(privateDir, 'previous'), commit, true);
    // No asynchronous yield between the two renames, on Windows as well as Linux.
    renameHeld(fresh, destination, commit);
    return result;
  } finally {
    clearInterval(heartbeat);
    // Cleanup only: the whole snapshot is already published (or the run's own error is on its way),
    // so a cleanup that fails must not replace that result. The next recovery finishes it.
    try {
      // Release PID ownership even if another live writer defers this commit's recovery.
      renameIfPresent(privateDir, join(dir, `${commit}.run-${id}`));
      recoverSnapshots(dir, id);
    } catch {}
  }
}
