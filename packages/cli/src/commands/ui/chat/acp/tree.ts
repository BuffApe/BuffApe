/**
 * The agent's descendants, on every system: a dead parent's children outlive it (on Windows
 * `taskkill /T` follows only live parents and a detached child leaves Node's job object; on POSIX
 * a child that calls `setsid` leaves the agent's process group). While a turn runs, one process
 * list (`listing.ts`) when the agent starts and then every 2 s notes the agent and each
 * descendant by pid, start time and command line hash.
 *
 * Only two kinds of process are ever killed:
 * - a noted one whose pid, start time and command line all still match the note;
 * - a live descendant of such a proven, live process, started no earlier than it.
 * A tree is never walked from a dead or unproven process: a dead parent proves nothing.
 * At a stop on POSIX the tree is listed before the agent's group kill and again after it: what
 * the first list found (a child that left the group, whose parent the kill then ends) and the
 * second still proves is killed too.
 *
 * The limits: a grandchild started and orphaned between two polls can be missed; and a daemon
 * that double-forks and reparents to init between polls escapes. Both run with the agent's own
 * rights, and an agent can persist in other ways too (a scheduled task, a service, a login item).
 * The studio also reaps at its start (AC4). Plain Node only.
 */
import { spawnSync } from 'node:child_process';
import { type Listed, listProcesses, type Noted } from './listing.ts';

export type { Listed, Noted };

const POLL = 2000;

const key = (entry: Noted) => `${entry.pid}:${entry.started}`;
const noteOf = ({ pid, started, command }: Listed): Noted => ({ pid, started, command });

/** The live processes that prove a note: same pid, start time and (non-empty) command hash. */
export function provenLive(list: readonly Listed[], notes: readonly Noted[]): Listed[] {
  const live = new Map(list.map((entry) => [entry.pid, entry]));
  return notes.flatMap((note) => {
    const now = live.get(note.pid);
    return now && note.command && now.started === note.started && now.command === note.command
      ? [now]
      : [];
  });
}

/** The live processes a note names whose identity doesn't match it: left alone, and logged. */
export function unprovenLive(list: readonly Listed[], notes: readonly unknown[]): Listed[] {
  const proven = new Set(provenLive(list, notes.filter(isNoted)).map(key));
  const pids = new Set(
    notes.flatMap((note) => {
      const pid = (note as { pid?: unknown })?.pid;
      return typeof pid === 'number' ? [pid] : [];
    }),
  );
  return list.filter((entry) => pids.has(entry.pid) && !proven.has(key(entry)));
}

export const isNoted = (value: unknown): value is Noted =>
  typeof value === 'object' &&
  value !== null &&
  Number.isSafeInteger((value as Noted).pid) &&
  typeof (value as Noted).started === 'string' &&
  /^\d+$/.test((value as Noted).started) &&
  typeof (value as Noted).command === 'string';

/** The proven processes and every live descendant of theirs, each started no earlier than its parent. */
export function descendantsOf(list: readonly Listed[], proven: readonly Listed[]): Listed[] {
  const found = new Map(proven.map((entry) => [entry.pid, entry]));
  for (let grew = true; grew; ) {
    grew = false;
    for (const entry of list) {
      const parent = found.get(entry.ppid);
      if (!parent || found.has(entry.pid) || entry.pid === entry.ppid) continue;
      if (entry.pid === process.pid || entry.pid <= 4) continue;
      if (BigInt(entry.started) < BigInt(parent.started)) continue;
      found.set(entry.pid, entry);
      grew = true;
    }
  }
  return [...found.values()];
}

/** Kills each process by pid: only ones the list just taken proves. */
export function killListed(processes: readonly Listed[], platform = process.platform): void {
  if (!processes.length) return;
  if (platform === 'win32') {
    const args = processes.flatMap((entry) => ['/PID', String(entry.pid)]);
    spawnSync('taskkill', ['/F', ...args], { stdio: 'ignore', windowsHide: true });
    return;
  }
  for (const entry of processes)
    try {
      process.kill(entry.pid, 'SIGKILL');
    } catch {
      /* Already gone. */
    }
}

export interface TreeWatch {
  /** Called with the agent and every descendant noted so far, each time one is added. */
  onNote(listener: (agent: Noted, descendants: readonly Noted[]) => void): void;
  /**
   * Stops noting, lists the tree, runs the group kill it is given, then kills every process the
   * first list or a note names that a second list still proves, and its live descendants: a child
   * that left the agent's group is still its child in the first list. Resolves false when the
   * last list failed: what was noted may still run (the bridge then keeps its leftover file).
   */
  kill(groupKill?: () => void): Promise<boolean>;
}

/** How the watch lists and kills: the system's own, or a test's. */
export interface TreeHost {
  list: (platform: NodeJS.Platform, signal?: AbortSignal) => Promise<Listed[] | null>;
  kill: (processes: readonly Listed[], platform: NodeJS.Platform) => void;
}
const SYSTEM: TreeHost = { list: listProcesses, kill: killListed };

export function watchTree(
  agentPid: number | undefined,
  interval = POLL,
  platform: NodeJS.Platform = process.platform,
  host: TreeHost = SYSTEM,
): TreeWatch {
  const listeners: ((agent: Noted, descendants: readonly Noted[]) => void)[] = [];
  const noted = new Map<string, Noted>();
  let agent: Noted | null = null;
  let polling: Promise<void> = Promise.resolve();
  const stopped = new AbortController();
  const off = !['win32', 'linux', 'darwin'].includes(platform) || !agentPid;
  const notes = () => [...(agent ? [agent] : []), ...noted.values()];
  const note = (list: readonly Listed[]) => {
    let added = false;
    if (!agent) {
      const own = list.find((entry) => entry.pid === agentPid && entry.ppid === process.pid);
      if (!own?.command) return;
      agent = noteOf(own);
      added = true;
    }
    for (const entry of descendantsOf(list, provenLive(list, notes()))) {
      if (entry.pid === agent.pid || noted.has(key(entry)) || !entry.command) continue;
      noted.set(key(entry), noteOf(entry));
      added = true;
    }
    const current = agent;
    if (added) for (const listener of listeners) listener(current, [...noted.values()]);
  };
  let busy = false;
  /** One list at a time: a tick while one runs is skipped. */
  const poll = () => {
    if (busy || stopped.signal.aborted) return;
    busy = true;
    polling = host
      .list(platform, stopped.signal)
      .then((list) => {
        if (list && !stopped.signal.aborted) note(list);
      })
      .finally(() => {
        busy = false;
      });
  };
  const timer = off ? null : setInterval(poll, interval);
  timer?.unref();
  // At once, so the agent itself is noted (and can be proven) before any child.
  if (!off) poll();
  return {
    onNote: (listener) => void listeners.push(listener),
    async kill(groupKill = () => undefined) {
      if (timer) clearInterval(timer);
      // A poll still running is dropped: what it would have noted falls in the limit above.
      stopped.abort();
      if (off) {
        groupKill();
        return true;
      }
      await polling;
      // On POSIX the group kill ends the agent, and a child that left its group is then init's:
      // listed first, it is still the agent's. On Windows `taskkill /T` follows the live tree,
      // so a list is needed only for what was noted beyond the agent.
      const posix = platform !== 'win32';
      const before = posix ? await host.list(platform) : null;
      const listed = before ? descendantsOf(before, provenLive(before, notes())) : [];
      groupKill();
      if (!posix && !noted.size) return true;
      const after = await host.list(platform);
      if (!after) return false;
      const proven = provenLive(after, [...notes(), ...listed.map(noteOf)]);
      host.kill(descendantsOf(after, proven), platform);
      return true;
    },
  };
}
