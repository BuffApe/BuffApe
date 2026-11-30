import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import {
  factsSupported,
  type Liveness,
  type ProcessIdentity,
  processState,
  sameProcess,
  studioFacts,
} from './process-facts.ts';
import { chatError } from './prompt.ts';

const identity = z.object({
  pid: z.number().int().positive().safe(),
  started: z.string().min(1).max(128),
  boot: z.string().min(1).max(128).optional(),
});
const lockSchema = z.object({
  id: z.string().uuid(),
  owner: identity,
  machine: z.object({
    hostname: z.string().min(1),
    boot: z.string().optional(),
    namespace: z.string().optional(),
  }),
});
type Lock = z.infer<typeof lockSchema>;
export interface StudioLease {
  release(): void;
}
interface LockHost {
  platform: NodeJS.Platform;
  owner: typeof studioFacts;
  state: typeof processState;
  machine: (owner: ProcessIdentity) => Lock['machine'];
}

function machine(owner: ProcessIdentity): Lock['machine'] {
  return {
    hostname: hostname(),
    boot: owner.boot,
    namespace: process.platform === 'linux' ? readlinkSync('/proc/self/ns/pid') : undefined,
  };
}
const native: LockHost = {
  platform: process.platform,
  owner: studioFacts,
  state: processState,
  machine,
};
const held = new Set<string>();

function readLock(file: string): Lock | null {
  try {
    if (!lstatSync(file).isFile()) throw chatError('chat.studioUnknown');
    return lockSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw chatError('chat.studioUnknown');
  }
}

function matches(current: Lock | null, own: Lock): boolean {
  return current?.id === own.id && sameProcess(current.owner, own.owner);
}

async function readStableLock(file: string): Promise<Lock | null> {
  try {
    return readLock(file);
  } catch {
    await setTimeout(75);
    try {
      readLock(file);
    } catch {
      throw chatError('chat.studioUnknown');
    }
    throw chatError('chat.studioRetry');
  }
}

async function ownerState(old: Lock, own: Lock, host: LockHost) {
  const a = old.machine;
  const b = own.machine;
  if (a.hostname !== b.hostname) {
    if (host.platform !== 'darwin') throw chatError('chat.studioUnknown');
    // A Mac's hostname follows its network, so this Mac may have written it: a live owner is busy.
    const state = await host.state(old.owner);
    throw chatError(state === 'alive' ? 'chat.studioBusy' : 'chat.studioUnknown');
  }
  const rule = machineRule(a, b, host.platform);
  if (rule === 'unknown') throw chatError('chat.studioUnknown');
  return rule === 'gone' ? 'gone' : host.state(old.owner);
}

/**
 * Whether a lock's machine is this one: 'same' (the owner may be asked), 'gone' (this Linux booted
 * since: its processes are gone) or 'unknown' (another host, boot or pid namespace, which a
 * container, WSL or a shared drive can make: no process of it can be judged from here).
 */
function machineRule(
  a: Lock['machine'],
  b: Lock['machine'],
  platform: NodeJS.Platform,
): 'same' | 'gone' | 'unknown' {
  if (a.hostname !== b.hostname) return 'unknown';
  if (platform === 'linux' && a.boot && b.boot && a.boot !== b.boot) return 'gone';
  return a.boot !== b.boot || a.namespace !== b.namespace ? 'unknown' : 'same';
}

function remove(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    /* Leave an inaccessible file for the next start. */
  }
}

/** A claim older than this was left by a crashed takeover: name the way out. */
const CLAIM_STALE_MS = 10_000;

function claimAge(claim: string): number {
  try {
    return Date.now() - statSync(claim).mtimeMs;
  } catch {
    return 0;
  }
}

/** A short exclusive claim serializes stale-lock replacements; the lock itself never disappears. */
async function takeOver(file: string, own: Lock, host: LockHost): Promise<void> {
  const claim = `${file}.claim`;
  try {
    writeFileSync(claim, own.id, { flag: 'wx', mode: 0o600 });
  } catch {
    // Deleting studio.json clears a crashed claim too: the next clean start removes it.
    throw chatError(claimAge(claim) > CLAIM_STALE_MS ? 'chat.studioUnknown' : 'chat.studioRetry');
  }
  const temp = `${file}.${own.id}.tmp`;
  try {
    const old = await readStableLock(file);
    if (!old) throw chatError('chat.studioRetry');
    const state = await ownerState(old, own, host);
    if (state !== 'gone')
      throw chatError(state === 'alive' ? 'chat.studioBusy' : 'chat.studioRetry');
    if (!matches(await readStableLock(file), old)) throw chatError('chat.studioRetry');
    writeFileSync(temp, JSON.stringify(own), { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    remove(temp);
    remove(claim);
  }
}

async function writeLock(file: string, own: Lock, host: LockHost): Promise<void> {
  try {
    writeFileSync(file, JSON.stringify(own), { flag: 'wx', mode: 0o600 });
    // Deleting studio.json is the manual escape from a crashed stale-lock claim too.
    remove(`${file}.claim`);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw chatError('chat.studioRetry');
  }
  await takeOver(file, own, host);
}

function lease(file: string, own: Lock, key: string): StudioLease {
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      if (matches(readLock(file), own)) remove(file);
    } catch {
      /* Never remove a lock whose ownership cannot be read. */
    }
    held.delete(key);
    process.removeListener('exit', release);
  };
  process.once('exit', release);
  return { release };
}

/** The in-process claim also closes the window before the asynchronous OS query finishes. */
export async function takeStudioLock(root: string, host: LockHost = native): Promise<StudioLease> {
  if (!factsSupported()) return { release() {} };
  const canonical = realpathSync(root);
  const key = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
  if (held.has(key)) throw chatError('chat.studioBusy');
  held.add(key);
  try {
    const owner = await host.owner();
    if (!owner) throw chatError('chat.studioRetry');
    const own: Lock = { id: randomUUID(), owner, machine: host.machine(owner) };
    mkdirSync(join(canonical, '.ape'), { recursive: true, mode: 0o700 });
    const file = join(canonical, '.ape', 'studio.json');
    await writeLock(file, own, host);
    return lease(file, own, key);
  } catch (error) {
    held.delete(key);
    throw error;
  }
}

/** The studio lock as a read sees it: none, held from this machine (with its owner), or not provably ours. */
export type LockedStudio =
  | { machine: 'none' }
  | { machine: 'other' }
  | { machine: 'same'; owner: ProcessIdentity };

/**
 * Read-only: never takes, replaces or removes the lock, and signals nothing. A missing lock is no
 * studio; a lock from another host, boot or pid namespace, an unreadable one, a failed query or an
 * unsupported platform is not provably ours ('other'), by the same rule as a takeover.
 */
export async function readLockedStudio(
  root: string,
  host: Pick<LockHost, 'platform' | 'owner' | 'machine'> = native,
): Promise<LockedStudio> {
  if (!factsSupported()) return { machine: 'other' };
  try {
    const lock = readLock(join(realpathSync(root), '.ape', 'studio.json'));
    if (!lock) return { machine: 'none' };
    const mine = await host.owner();
    if (!mine) return { machine: 'other' };
    const rule = machineRule(lock.machine, host.machine(mine), host.platform);
    return rule === 'unknown' ? { machine: 'other' } : { machine: 'same', owner: lock.owner };
  } catch {
    return { machine: 'other' };
  }
}

/** Whether the studio holding this product's lock is alive; unknown when it cannot be proven. */
export async function lockedStudio(
  root: string,
  state: typeof processState = processState,
  host?: Pick<LockHost, 'platform' | 'owner' | 'machine'>,
): Promise<Liveness> {
  const lock = await readLockedStudio(root, host);
  if (lock.machine === 'none') return 'gone';
  if (lock.machine === 'other') return 'unknown';
  return state(lock.owner).catch((): Liveness => 'unknown');
}
