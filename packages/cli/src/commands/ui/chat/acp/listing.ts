/**
 * Every process on the machine in one call: pid, parent pid, start time, name and a hash of its
 * command line. Windows: one CIM query (start times in ticks). POSIX: `ps -A` with `lstart` in
 * UTC (start times in seconds). The full command line stays in memory for the caller's checks;
 * only its hash is ever written down. Plain Node only.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ProcessIdentity } from '../process-facts.ts';

/** A process as the bridge notes it: its identity and its command line's hash. */
export interface Noted extends ProcessIdentity {
  command: string;
}

export interface Listed extends Noted {
  ppid: number;
  name: string;
  /** The command line itself: never written down. */
  line: string;
}

const QUERY_MS = 10_000;
const execute = promisify(execFile);

export const commandHash = (line: string): string =>
  line ? createHash('sha256').update(line).digest('hex').slice(0, 32) : '';

const WINDOWS_LIST = `
$ErrorActionPreference = 'Stop'
$utf8 = [Text.Encoding]::UTF8
try {
  Get-CimInstance Win32_Process | ForEach-Object {
    if ($_.CreationDate) {
      $name = [Convert]::ToBase64String($utf8.GetBytes([string]$_.Name))
      $line = [Convert]::ToBase64String($utf8.GetBytes([string]$_.CommandLine))
      '{0} {1} {2} {3} {4}' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToUniversalTime().Ticks, $name, $line
    }
  }
} catch { exit 4 }
`;

const fromBase64 = (text: string | undefined) => Buffer.from(text ?? '', 'base64').toString('utf8');

function listed(pid: string, ppid: string, started: string, name: string, line: string): Listed {
  return { pid: Number(pid), ppid: Number(ppid), started, name, line, command: commandHash(line) };
}

async function windowsList(signal?: AbortSignal, timeout = QUERY_MS): Promise<Listed[]> {
  const SystemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const shell = join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await execute(
    shell,
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST],
    {
      env: { SystemRoot },
      windowsHide: true,
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      ...(signal ? { signal } : {}),
    },
  );
  return stdout.split(/\r?\n/).flatMap((text) => {
    const match = /^(\d+) (\d+) (\d+) (\S*) (\S*)$/.exec(text.trim());
    if (!match) return [];
    const [, pid = '', ppid = '', started = '', name, line] = match;
    return [listed(pid, ppid, started, fromBase64(name), fromBase64(line))];
  });
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

/** `ps`'s `lstart` in UTC (`Wed Dec  9 16:14:33 2026`) as seconds since 1970. */
function lstartSeconds(month: string, day: string, time: string, year: string): string | null {
  const index = MONTHS.indexOf(month.toLowerCase());
  const [h, m, s] = time.split(':').map(Number);
  const ms = Date.UTC(Number(year), index, Number(day), h ?? NaN, m ?? NaN, s ?? NaN);
  return index < 0 || Number.isNaN(ms) ? null : String(ms / 1000);
}

async function posixList(signal?: AbortSignal, timeout = QUERY_MS): Promise<Listed[]> {
  const ps = ['/bin/ps', '/usr/bin/ps'].find((path) => existsSync(path)) ?? '/bin/ps';
  const { stdout } = await execute(ps, ['-A', '-o', 'pid=,ppid=,lstart=,args='], {
    env: { LC_ALL: 'C', TZ: 'UTC0' },
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    ...(signal ? { signal } : {}),
  });
  return parsePs(stdout);
}

/** `ps -A -o pid=,ppid=,lstart=,args=` read in the C locale and UTC. */
export function parsePs(stdout: string): Listed[] {
  return stdout.split('\n').flatMap((text) => {
    const match = /^\s*(\d+)\s+(\d+)\s+\S+\s+(\S+)\s+(\d+)\s+(\S+)\s+(\d+)\s?(.*)$/.exec(text);
    if (!match) return [];
    const [, pid = '', ppid = '', month = '', day = '', time = '', year = '', line = ''] = match;
    const started = lstartSeconds(month, day, time, year);
    const name = (line.split(' ')[0] ?? '').replace(/^.*\//, '');
    return started ? [listed(pid, ppid, started, name, line)] : [];
  });
}

/**
 * Every process, in one call; null where it can't be listed, on failure or past the timeout (10 s;
 * tests may give a longer one).
 */
export async function listProcesses(
  platform: NodeJS.Platform = process.platform,
  signal?: AbortSignal,
  timeout = QUERY_MS,
): Promise<Listed[] | null> {
  try {
    if (platform === 'win32') return await windowsList(signal, timeout);
    if (platform === 'linux' || platform === 'darwin') return await posixList(signal, timeout);
    return null;
  } catch {
    return null;
  }
}
