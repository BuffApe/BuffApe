import { randomUUID } from 'node:crypto';
import { readFileSync, readlinkSync } from 'node:fs';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { type ProcessFacts, type ProcessIdentity, processFacts } from './ui/chat/process-facts.ts';

/** The owner a lock names: this process, when it started, and where it runs. */
interface Owner {
  pid: number;
  /** The wall-clock start of the process, epoch ms (`performance.timeOrigin`: sleep never moves it). */
  started: number;
  host: string;
  platform: string;
  /** Linux only: the pid namespace, which says whose process ids these are. */
  ns?: string;
  /** Linux only: the process's own start ticks (`/proc/self/stat`, field 22) and the boot id. */
  ticks?: string;
  boot?: string;
}
type Read = (pid: number) => Promise<ProcessFacts>;
type ToMs = (facts: ProcessIdentity) => Promise<number | undefined> | number | undefined;

/** Without exact facts, a start time within this many ms is the same process (a reused pid takes longer). */
const SAME = 60_000;
/** A takeover claim this old was left by a process that died holding it. */
const CLAIM_STALE = 60_000;

const linux = process.platform === 'linux';
export const mergeLockName = 'ape-merge.lock';
const readSync = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};
function namespace(): string | undefined {
  try {
    return linux ? readlinkSync('/proc/self/ns/pid') : undefined;
  } catch {
    return undefined;
  }
}
/** This process's own start ticks and the boot id, the same facts a reader gets from /proc. */
function linuxFacts(): { ticks: string; boot: string } | undefined {
  const procStat = readSync('/proc/self/stat');
  const ticks = procStat?.slice(procStat.lastIndexOf(')') + 2).split(' ')[19];
  const boot = readSync('/proc/sys/kernel/random/boot_id')?.trim();
  return ticks && /^\d+$/.test(ticks) && boot ? { ticks, boot } : undefined;
}

/**
 * What the merge lock holds: the change id on the first line (what `mergingChange` reads),
 * then the owner as JSON. Free to write: nothing is asked of the system beyond two small reads.
 */
export function lockText(change: string): string {
  const ns = namespace();
  const exact = linux ? linuxFacts() : undefined;
  const owner: Owner = {
    pid: process.pid,
    started: Math.round(performance.timeOrigin),
    host: hostname(),
    platform: process.platform,
    ...(ns ? { ns } : {}),
    ...exact,
  };
  return `${change}\n${JSON.stringify(owner)}\n`;
}

/** The first line: the change id, or the word a release writes. */
export const lockHolder = (text: string): string => text.split('\n')[0] ?? '';

function ownerOf(text: string): Owner | undefined {
  try {
    const o = JSON.parse(text.split('\n')[1] ?? '') as Partial<Owner>;
    return Number.isSafeInteger(o.pid) &&
      typeof o.started === 'number' &&
      typeof o.host === 'string' &&
      typeof o.platform === 'string'
      ? (o as Owner)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A foreign process's start time in epoch ms, from what the platform's own reader gives: Windows
 * ticks since year 1, macOS's ps date (in UTC), and on Linux clock ticks (100 a second) after boot.
 */
async function startedMs(facts: ProcessIdentity): Promise<number | undefined> {
  const { started } = facts;
  if (process.platform === 'win32' && /^\d+$/.test(started))
    return Number((BigInt(started) - 621355968000000000n) / 10000n);
  if (linux && /^\d+$/.test(started)) {
    const procStat = await readFile('/proc/stat', 'utf8').catch(() => '');
    const btime = /^btime (\d+)$/m.exec(procStat)?.[1];
    return btime ? Number(btime) * 1000 + Number(started) * 10 : undefined;
  }
  const date = Date.parse(`${started} UTC`);
  return Number.isNaN(date) ? undefined : date;
}

/**
 * Whether the process now at the owner's pid is not the owner. On Linux, with the owner's own start
 * ticks and boot id and the reader's, they must match exactly (no clock is involved, so a machine
 * that slept changes nothing). Otherwise the start times (`ms`, the reader's, in epoch ms) must
 * differ by more than the tolerance; with no start time to compare, the owner is not judged gone.
 */
export function lockOwnerGone(
  owner: Pick<Owner, 'started' | 'ticks' | 'boot'>,
  current: ProcessIdentity,
  ms: number | undefined,
): boolean {
  if (owner.ticks && owner.boot && current.boot !== undefined)
    return owner.ticks !== current.started || owner.boot !== current.boot;
  return ms !== undefined && Math.abs(ms - owner.started) > SAME;
}

/** Only an owner on this very computer, platform and pid namespace can be judged at all. */
const here = (owner: Owner): boolean => {
  const ns = namespace();
  return (
    owner.host === hostname() &&
    owner.platform === process.platform &&
    owner.ns === ns &&
    (!linux || ns !== undefined)
  );
};

async function gone(owner: Owner, read: Read, toMs: ToMs): Promise<boolean> {
  const current = await read(owner.pid).catch(() => undefined);
  if (current === undefined) return false;
  if (current === null) return true;
  return lockOwnerGone(owner, current, await toMs(current));
}

/**
 * A takeover claim serializes processes: written with `wx` holding a token only its writer knows,
 * so one wins. A claim a crashed process left (over a minute old) is moved aside, which only one
 * taker can do, and only if it is still the very claim that was seen; then the winner writes its own.
 */
async function claimed(claim: string, token: string): Promise<boolean> {
  const take = () =>
    writeFile(claim, token, { flag: 'wx' }).then(
      () => true,
      () => false,
    );
  if (await take()) return true;
  const seen = await readFile(claim, 'utf8').catch(() => undefined);
  const age = await stat(claim).then(
    (s) => Date.now() - s.mtimeMs,
    () => 0,
  );
  if (seen === undefined || age <= CLAIM_STALE) return false;
  const aside = `${claim}.${token}`;
  if (
    !(await rename(claim, aside).then(
      () => true,
      () => false,
    ))
  )
    return false;
  const moved = await readFile(aside, 'utf8').catch(() => undefined);
  await unlink(aside).catch(() => undefined);
  return moved === seen && (await take());
}

/**
 * Removes a lock whose owner is proven gone: its process is not running, or its pid now belongs to
 * a process that started at another time. A lock with no owner (an older ape's, or a release's),
 * one from another computer, platform or pid namespace, or whose owner cannot be told, is left
 * alone, and so is one a second process is already taking over. A taker that loses a race gets false.
 */
export async function reclaimDeadLock(
  path: string,
  read: Read = processFacts,
  toMs: ToMs = startedMs,
  recoverCheckout?: (name: string) => Promise<boolean>,
): Promise<boolean> {
  const text = await readFile(path, 'utf8').catch(() => undefined);
  const owner = text === undefined ? undefined : ownerOf(text);
  if (!owner || !here(owner) || !(await gone(owner, read, toMs))) return false;
  const claim = `${path}.claim`;
  const token = randomUUID();
  if (!(await claimed(claim, token))) return false;
  try {
    if ((await readFile(path, 'utf8').catch(() => undefined)) !== text) return false;
    const checkout = text?.split('\n')[2];
    if (checkout) {
      if (!(await recoverCheckout?.(checkout))) return false;
      // Cleanup can take long enough for another process to take over the claim.
      if ((await readFile(claim, 'utf8').catch(() => undefined)) !== token) return false;
      if ((await readFile(path, 'utf8').catch(() => undefined)) !== text) return false;
    }
    // A second taker that lost the race finds the lock already gone: busy, not a crash.
    return await unlink(path).then(
      () => true,
      () => false,
    );
  } finally {
    // Only our own claim is ours to remove.
    if ((await readFile(claim, 'utf8').catch(() => undefined)) === token)
      await unlink(claim).catch(() => undefined);
  }
}
