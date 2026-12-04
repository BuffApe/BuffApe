// The dev servers a linked worktree's snapshot started, recorded beside its lock so that the next run
// of the same worktree can stop what a hard kill (a crash, a closed terminal) left running. A process
// is stopped only when its id, its start time and its whole command line all still match the record
// and that line holds this checkout's own path: an id the system gave to another process is never hit.
import { execFile } from 'node:child_process';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { descendants } from './snapshot-owners.ts';

export interface ServerProcess {
  pid: number;
  parent: number;
  start: string;
  command: string;
}

const run = promisify(execFile);
const options = {
  encoding: 'utf8' as const,
  windowsHide: true,
  timeout: 30_000,
  maxBuffer: 64 << 20,
};
const WINDOWS =
  'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() })`t$($_.CommandLine)" }';
const POSIX = /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/;

/** Every process now, with its start time and command line. */
export async function processTable(): Promise<ServerProcess[]> {
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell', ['-NoProfile', '-Command', WINDOWS], options);
    return stdout.split(/\r?\n/).flatMap((line) => {
      const [pid, parent, start = '', ...command] = line.split('\t');
      return pid && parent
        ? [{ pid: Number(pid), parent: Number(parent), start, command: command.join('\t') }]
        : [];
    });
  }
  const { stdout } = await run('ps', ['-A', '-o', 'pid=,ppid=,lstart=,args='], {
    ...options,
    env: { ...process.env, LC_ALL: 'C' },
  });
  return stdout.split('\n').flatMap((line) => {
    const cells = POSIX.exec(line);
    return cells
      ? [
          {
            pid: Number(cells[1]),
            parent: Number(cells[2]),
            start: cells[3] as string,
            command: cells[4] as string,
          },
        ]
      : [];
  });
}

/** A start in epoch milliseconds: Windows gives a FILETIME (100 ns since 1601), `ps` a date. */
export function startTime(start: string) {
  const time = /^\d+$/.test(start)
    ? Number(start) / 10_000 - 11_644_473_600_000
    : Date.parse(start);
  return Number.isFinite(time) ? time : undefined;
}

/** The trees below `roots`, each child started at or after its parent (see `descendants`). */
export function processTrees(table: readonly ServerProcess[], roots: readonly number[]) {
  const pairs = table.map(({ pid, parent }) => `${pid} ${parent}`).join('\n');
  const starts = new Map<number, number>();
  for (const { pid, start } of table) {
    const time = startTime(start);
    if (time !== undefined) starts.set(pid, time);
  }
  return new Set(roots.flatMap((root) => [...descendants(pairs, root, starts)]));
}

/** Whether a command line holds `path` itself: a separator, a quote, a space or the end follows. */
export function holdsPath(command: string, path: string) {
  for (const form of new Set([path, path.replaceAll('\\', '/')]))
    for (let at = command.indexOf(form); at >= 0; at = command.indexOf(form, at + 1))
      if (/^($|[\\/"' ])/.test(command.slice(at + form.length))) return true;
  return false;
}

/** The servers' process trees, from their own processes down. */
export function serverTrees(table: readonly ServerProcess[], roots: readonly number[]) {
  const tree = processTrees(table, roots);
  return table.filter((entry) => tree.has(entry.pid) && entry.start !== '');
}

/** The recorded processes that are still the very same ones, and this checkout's. */
export function reapable(
  recorded: readonly ServerProcess[],
  table: readonly ServerProcess[],
  checkout: string,
): number[] {
  const now = new Map(table.map((entry) => [entry.pid, entry]));
  return recorded
    .filter((entry) => {
      const current = now.get(entry.pid);
      return (
        !!current &&
        entry.start !== '' &&
        current.start === entry.start &&
        current.command === entry.command &&
        holdsPath(entry.command, checkout)
      );
    })
    .map((entry) => entry.pid);
}

export function recordServers(file: string, entries: readonly ServerProcess[]) {
  writeFileSync(`${file}.tmp`, JSON.stringify(entries));
  renameSync(`${file}.tmp`, file);
}

export function forgetServers(file: string) {
  rmSync(file, { force: true });
}

function recorded(file: string): ServerProcess[] | undefined {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter(
      (entry): entry is ServerProcess =>
        Number.isSafeInteger(entry?.pid) &&
        entry.pid > 0 &&
        typeof entry.start === 'string' &&
        typeof entry.command === 'string',
    );
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : [];
  }
}

/**
 * Stop what an earlier run of this worktree left running, then forget the record. Called with the
 * worktree's lock held, so the run that wrote it is over. A table that cannot be read keeps the
 * record for the next run.
 */
export async function reapServers(
  file: string,
  checkout: string,
  table: () => Promise<ServerProcess[]> = processTable,
  kill: (pid: number) => void = (pid) => process.kill(pid, 'SIGKILL'),
) {
  const entries = recorded(file);
  if (entries === undefined) return [];
  const now = await table().catch(() => undefined);
  if (!now) return [];
  const pids = reapable(entries, now, checkout);
  for (const pid of pids)
    try {
      kill(pid);
    } catch {
      // Gone between the lookup and the kill.
    }
  forgetServers(file);
  return pids;
}
