import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

export interface ProcessIdentity {
  pid: number;
  started: string;
  boot?: string;
}
export interface TurnProcess extends ProcessIdentity {
  owner: ProcessIdentity;
  shell?: ProcessIdentity;
  stopping?: boolean;
}

const WINDOWS_FACTS = `
$ErrorActionPreference = 'Stop'
try {
  $p = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$env:APE_TURN_PID)
  if (!$p) { exit 3 }
  $p.CreationDate.ToUniversalTime().Ticks.ToString()
} catch { exit 4 }
`;

const WINDOWS_CHILDREN = `
$ErrorActionPreference = 'Stop'
try {
  $p = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$env:APE_TURN_PID)
  if (!$p -or $p.CreationDate.ToUniversalTime().Ticks.ToString() -ne $env:APE_TURN_STARTED) { exit 3 }
  $children = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId = ' + [int]$env:APE_TURN_PID) |
    Where-Object { $_.Name -notin @('conhost.exe', 'OpenConsole.exe') } |
    ForEach-Object { @{pid=[int]$_.ProcessId; started=$_.CreationDate.ToUniversalTime().Ticks.ToString()} })
  ConvertTo-Json -Compress -InputObject $children
} catch { exit 4 }
`;

export interface FactsHost {
  platform: NodeJS.Platform;
  gone?: (pid: number) => boolean;
  read: (path: string) => string | Promise<string>;
  exec: (
    file: string,
    args: string[],
    env?: NodeJS.ProcessEnv,
    timeout?: number,
  ) => string | Promise<string>;
}
const execute = promisify(execFile);
const native: FactsHost = {
  platform: process.platform,
  gone: windowsGone,
  read: (path) => readFile(path, 'utf8'),
  exec: async (file, args, env, timeout = 5000) =>
    (
      await execute(file, args, {
        env,
        windowsHide: true,
        timeout,
      })
    ).stdout.trim(),
};

export const factsSupported = (platform = process.platform): boolean =>
  ['darwin', 'linux', 'win32'].includes(platform);

async function windowsFacts(pid: number, host: FactsHost): Promise<ProcessIdentity | undefined> {
  const SystemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const file = join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const started = await host.exec(
    file,
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_FACTS],
    {
      SystemRoot,
      APE_TURN_PID: String(pid),
    },
  );
  return /^\d+$/.test(started) ? { pid, started } : undefined;
}

/** What an unresolved shim's real child may take to appear, and what one query may take, under load. */
const CHILD_WINDOW_MS = 15_000;
const QUERY_MS = 10_000;
const realClock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
};
export type Clock = typeof realClock;

/**
 * An unresolved shim must have exactly one live child born after this exact wrapper. A slow query
 * (PowerShell starting under load) or a short-lived helper beside the real child is waited out,
 * not read as "cannot identify"; the answer is still only ever a child the wrapper proves.
 */
export async function childFacts(
  shell: ProcessIdentity,
  host: FactsHost = native,
  clock: Clock = realClock,
): Promise<ProcessIdentity | undefined> {
  if (host.platform !== 'win32') return;
  const SystemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const file = join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const until = clock.now() + CHILD_WINDOW_MS;
  while (clock.now() < until) {
    let values: unknown;
    try {
      const text = await host.exec(
        file,
        ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_CHILDREN],
        { SystemRoot, APE_TURN_PID: String(shell.pid), APE_TURN_STARTED: shell.started },
        QUERY_MS,
      );
      values = JSON.parse(text);
    } catch (error) {
      // Exit 3: the wrapper is gone or is not this one. A timeout or a failed start is tried again.
      if ((error as { code?: unknown }).code === 3) return;
      await clock.sleep(200);
      continue;
    }
    if (!Array.isArray(values)) return;
    const children = values.filter(
      (item): item is ProcessIdentity =>
        item &&
        Number.isSafeInteger(item.pid) &&
        item.pid > 0 &&
        typeof item.started === 'string' &&
        /^\d+$/.test(item.started) &&
        BigInt(item.started) >= BigInt(shell.started),
    );
    if (children.length === 1) return children[0];
    await clock.sleep(100);
  }
}

/** Signal zero proves absence cheaply; access denied still needs the native identity query. */
function windowsGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

async function linuxFacts(
  pid: number,
  host: FactsHost,
): Promise<ProcessIdentity | null | undefined> {
  let stat: string;
  try {
    stat = await host.read(`/proc/${pid}/stat`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  if (fields[0] === 'Z' || fields[0] === 'X') return null;
  const started = fields[19];
  const boot = (await host.read('/proc/sys/kernel/random/boot_id')).trim();
  return started && /^\d+$/.test(started) && boot ? { pid, started, boot } : undefined;
}

/** Native facts only: null is gone; undefined means identity cannot be established. */
export async function processFacts(
  pid: number,
  host: FactsHost = native,
): Promise<ProcessIdentity | null | undefined> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;
  if (host.platform === 'win32' && host.gone?.(pid)) return null;
  try {
    if (host.platform === 'win32') return await windowsFacts(pid, host);
    if (host.platform === 'darwin') {
      const started = (
        await host.exec('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
          LC_ALL: 'C',
          TZ: 'UTC0',
        })
      ).trim();
      return started ? { pid, started } : null;
    }
    return host.platform === 'linux' ? await linuxFacts(pid, host) : undefined;
  } catch (error) {
    const failure = error as { code?: string | number; status?: number };
    const exit = failure.status ?? failure.code;
    return failure.code === 'ESRCH' || (host.platform === 'darwin' && exit === 1)
      ? null
      : undefined;
  }
}

export type ProcessFacts = ProcessIdentity | null | undefined;
export type Liveness = 'alive' | 'gone' | 'unknown';

/** Only a proven identity is permanent; a failed query is retried next time. */
export function createStudioFacts(
  read: () => Promise<ProcessFacts> = () => processFacts(process.pid),
) {
  let known: ProcessIdentity | undefined;
  let pending: Promise<ProcessFacts> | undefined;
  return (): Promise<ProcessFacts> => {
    if (known) return Promise.resolve(known);
    pending ??= read()
      .catch(() => undefined)
      .then((value) => {
        if (value) known = value;
        return value;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}
export const studioFacts = createStudioFacts();

/** Coalesce a poll's queries; unknown results expire immediately so the next read can retry. */
export function createFactsCache(read = processFacts, now = Date.now) {
  const reads = new Map<number, { at: number; value: Promise<ProcessFacts> }>();
  return (pid: number, fresh = false): Promise<ProcessFacts> => {
    const old = reads.get(pid);
    if (!fresh && old && now() - old.at < 3000) return old.value;
    const entry = { at: Number.POSITIVE_INFINITY, value: read(pid).catch(() => undefined) };
    reads.set(pid, entry);
    void entry.value.then((value) => {
      entry.at = now();
      if (value === undefined && reads.get(pid) === entry) reads.delete(pid);
    });
    return entry.value;
  };
}
const cachedFacts = createFactsCache();

export const sameProcess = (current: ProcessFacts, record: ProcessIdentity): boolean =>
  !!current &&
  current.pid === record.pid &&
  current.started === record.started &&
  current.boot === record.boot;

export async function currentFacts(record: ProcessIdentity, fresh = false): Promise<ProcessFacts> {
  return record.pid === process.pid ? studioFacts() : cachedFacts(record.pid, fresh);
}

export async function processState(
  record: ProcessIdentity,
  read = currentFacts,
): Promise<Liveness> {
  let current = await read(record);
  if (current !== undefined && !sameProcess(current, record)) current = await read(record, true);
  return current === undefined ? 'unknown' : sameProcess(current, record) ? 'alive' : 'gone';
}

export const processLives = async (record: ProcessIdentity): Promise<boolean> =>
  (await processState(record)) === 'alive';
