import { randomUUID } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { setTimeout } from 'node:timers/promises';
import {
  type ProcessFacts,
  type ProcessIdentity,
  processFacts,
  sameProcess,
  studioFacts,
} from './chat/process-facts.ts';
import { SnapshotBusy } from './snapshot-refusal.ts';

export { SnapshotBusy } from './snapshot-refusal.ts';

interface Owner {
  id: string;
  process: ProcessIdentity;
  host: string;
}
interface Facts {
  own: () => Promise<ProcessFacts>;
  read: (pid: number) => Promise<ProcessFacts>;
}
const unknown = () => new SnapshotBusy();
const busy = () => new SnapshotBusy();

function readOwner(path: string): Owner | undefined {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Owner;
    if (
      typeof value?.id !== 'string' ||
      !value.id ||
      typeof value.host !== 'string' ||
      !Number.isSafeInteger(value.process?.pid) ||
      value.process.pid <= 0 ||
      typeof value.process.started !== 'string' ||
      !value.process.started ||
      (value.process.boot !== undefined && typeof value.process.boot !== 'string')
    )
      throw unknown();
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new SnapshotBusy({ cause: error });
  }
}

async function stableOwner(path: string): Promise<Owner | undefined> {
  try {
    return readOwner(path);
  } catch {
    await setTimeout(75);
    return readOwner(path);
  }
}

async function gone(owner: Owner, facts: Facts): Promise<boolean> {
  if (owner.host !== hostname()) throw unknown();
  const current = await facts.read(owner.process.pid).catch(() => undefined);
  if (current === undefined) throw unknown();
  if (sameProcess(current, owner.process)) return false;
  if (current === null || current.started !== owner.process.started) return true;
  if (current.boot !== undefined && owner.process.boot !== undefined) return true;
  throw unknown();
}

function create(path: string, owner: Owner): boolean {
  try {
    writeFileSync(path, JSON.stringify(owner), { flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw new SnapshotBusy({ cause: error });
  }
}

function release(path: string, owner: Owner): void {
  try {
    if (readOwner(path)?.id === owner.id) unlinkSync(path);
  } catch {
    /* A missing, replaced or unreadable lock is never ours to remove. */
  }
}

/**
 * A claim left by a holder that died between creating and removing it is removed like a lock: only
 * when its owner is proven dead on this host, then taken once more. Anything unclear reads busy.
 */
async function takeClaim(claim: string, owner: Owner, facts: Facts): Promise<void> {
  if (create(claim, owner)) return;
  const stale = await stableOwner(claim);
  if (stale) {
    if (!(await gone(stale, facts))) throw busy();
    if (readOwner(claim)?.id !== stale.id) throw busy();
    unlinkSync(claim);
  }
  if (!create(claim, owner)) throw busy();
}

/** Only a proven dead owner is replaced; a short claim serializes concurrent takeovers. */
async function reclaim(path: string, owner: Owner, facts: Facts): Promise<void> {
  const claim = `${path}.claim`;
  await takeClaim(claim, owner, facts);
  try {
    const old = await stableOwner(path);
    if (old) {
      if (!(await gone(old, facts))) throw busy();
      if (readOwner(path)?.id !== old.id) throw busy();
      unlinkSync(path);
    }
    if (!create(path, owner)) throw busy();
  } finally {
    release(claim, owner);
  }
}

/** This identity query belongs only to a running Snapshot, never the merge fast path. */
export async function takeSnapshotLock(
  path: string,
  facts: Facts = { own: studioFacts, read: processFacts },
): Promise<{ release(): void }> {
  try {
    const process = await facts.own();
    if (!process) throw new SnapshotBusy();
    const owner = { id: randomUUID(), process, host: hostname() };
    if (!create(path, owner)) await reclaim(path, owner, facts);
    return { release: () => release(path, owner) };
  } catch (error) {
    throw error instanceof SnapshotBusy ? error : new SnapshotBusy({ cause: error });
  }
}
