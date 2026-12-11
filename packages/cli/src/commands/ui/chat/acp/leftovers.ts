/**
 * Agents a dead bridge left behind. While a bridge runs it keeps
 * `{ bridge, agent, started, descendants }` in `<folder>/<bridge pid>.json`: the bridge with the
 * identity the studio's process facts prove, the agent and its noted descendants as `tree.ts`
 * notes them (pid, start time, command line hash); it removes the file when it ends. The studio
 * calls `reapLeftAgents` when it starts. A reap kills only what `tree.ts` may kill: a noted
 * process whose pid, start time and command line hash all match, and the live descendants of
 * one; any other live process a file names is logged (pid and name) and left running. The folder is `<tmpdir>/ape-acp` on Windows (a per-user temp
 * folder) and `<tmpdir>/ape-acp-<uid>` elsewhere, mode 0700, refused when another user owns it
 * or its mode is looser. Plain Node only.
 */
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { en } from '../acp.en.ts';
import { es } from '../acp.es.ts';
import { type ProcessIdentity, processFacts, processState } from '../process-facts.ts';
import { listProcesses } from './listing.ts';
import {
  descendantsOf,
  isNoted,
  killListed,
  type Noted,
  provenLive,
  type TreeHost,
  unprovenLive,
} from './tree.ts';

export interface Leftover {
  bridge: ProcessIdentity | { pid: number };
  agent: Noted | { pid: number };
  started: string;
  descendants?: Noted[];
}

/** The per-user folder, under the system's temp folder (or a test's). */
export const leftoverFolder = (temp = tmpdir()): string =>
  process.platform === 'win32' || !process.getuid
    ? join(temp, 'ape-acp')
    : join(temp, `ape-acp-${process.getuid()}`);

/** Whether the folder is this user's own, private one; made when missing. */
export function ownFolder(folder: string): boolean {
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (process.platform === 'win32' || !process.getuid) return true;
    const stat = lstatSync(folder);
    return stat.isDirectory() && stat.uid === process.getuid() && (stat.mode & 0o077) === 0;
  } catch {
    return false;
  }
}

const proven = (identity: Leftover['bridge']): identity is ProcessIdentity =>
  typeof (identity as ProcessIdentity).started === 'string';

export interface LeftoverFile {
  ready: Promise<void>;
  /** Keeps the agent and its descendants as noted so far. */
  note(agent: Noted, descendants: readonly Noted[]): void;
  remove(): void;
}

/** Writes this bridge's file now, again once the bridge's identity is proven, and as it notes. */
export function keepLeftover(agentPid: number, folder = leftoverFolder()): LeftoverFile {
  const path = join(folder, `${process.pid}.json`);
  let removed = false;
  const started = new Date().toISOString();
  let value: Leftover = { bridge: { pid: process.pid }, agent: { pid: agentPid }, started };
  const write = (next: Leftover) => {
    value = next;
    if (removed || !ownFolder(folder)) return;
    try {
      writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
    } catch {
      /* Reaping is a fallback; a turn never fails over it. */
    }
  };
  write(value);
  const ready = processFacts(process.pid)
    .then((bridge) => {
      if (bridge) write({ ...value, bridge });
    })
    .catch(() => undefined);
  return {
    ready,
    note: (agent, descendants) => write({ ...value, agent, descendants: [...descendants] }),
    remove() {
      removed = true;
      rmSync(path, { force: true });
    },
  };
}

function readLeftover(path: string): Leftover | null {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Leftover;
    return Number.isSafeInteger(value?.bridge?.pid) && Number.isSafeInteger(value?.agent?.pid)
      ? value
      : null;
  } catch {
    return null;
  }
}

async function bridgeGone(bridge: Leftover['bridge']): Promise<boolean> {
  if (proven(bridge)) return (await processState(bridge)) === 'gone';
  try {
    process.kill(bridge.pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** Where a reap says what it left running. */
export type ReapLog = (line: string) => void;
const stderrLog: ReapLog = (line) => void process.stderr.write(`${line}\n`);

/** The studio's language (LANG), as the catalogs have it. */
const studioLocale = () =>
  /^es\b/i.test(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '')
    ? 'es'
    : 'en';

/** The log line for a process left running, from the catalog (`acp.leftRunning`). */
export function leftRunningLine(pid: number, name: string, locale = studioLocale()): string {
  const text = (locale === 'es' ? es : en)['acp.leftRunning'];
  return text.replace('{pid}', String(pid)).replace('{name}', () => name);
}

/**
 * Kills what one leftover names, only as `tree.ts` allows; resolves with how many, or null when
 * that can't be told now (the file is kept for a later try).
 */
async function reapOne(leftover: Leftover, log: ReapLog, host: TreeHost): Promise<number | null> {
  const named = [
    leftover.agent,
    ...(Array.isArray(leftover.descendants) ? leftover.descendants : []),
  ];
  const notes = named.filter(isNoted);
  const list = await host.list(process.platform);
  if (!list) return null;
  for (const entry of unprovenLive(list, named)) log(leftRunningLine(entry.pid, entry.name));
  const doomed = descendantsOf(list, provenLive(list, notes));
  host.kill(doomed, process.platform);
  return doomed.length;
}

/** Kills the agents whose bridge is gone and removes their files; resolves with how many. */
export async function reapLeftAgents(
  folder = leftoverFolder(),
  log: ReapLog = stderrLog,
  // Tests only: how processes are listed and killed.
  host: TreeHost = { list: listProcesses, kill: killListed },
): Promise<number> {
  let names: string[];
  try {
    if (!ownFolder(folder)) return 0;
    names = readdirSync(folder).filter((name) => /^\d+\.json$/.test(name));
  } catch {
    return 0;
  }
  let killed = 0;
  for (const name of names) {
    const path = join(folder, name);
    const leftover = readLeftover(path);
    if (leftover && !(await bridgeGone(leftover.bridge))) continue;
    const reaped = leftover ? await reapOne(leftover, log, host) : 0;
    if (reaped === null) continue;
    killed += reaped;
    // Only after the kills.
    rmSync(path, { force: true });
  }
  return killed;
}
