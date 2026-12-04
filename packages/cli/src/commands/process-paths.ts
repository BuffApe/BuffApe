// Which folders a running process holds: its command line names one, or (Linux, macOS) it works
// in one. Used before a worktree is removed; any failure to read the process table throws, and the
// caller then keeps every worktree.
import { execFile } from 'node:child_process';
import { readdir, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { readWindowsProcesses } from './stop.ts';

const run = promisify(execFile);
const big = { encoding: 'utf8' as const, maxBuffer: 64 * 1024 * 1024, windowsHide: true };

/** One process's command line and, where the system says, its working folder. */
export interface ProcessPlace {
  pid: number;
  command: string;
  cwd?: string;
}

async function windows(): Promise<ProcessPlace[]> {
  const script =
    'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress';
  const { stdout } = await run('powershell', ['-NoProfile', '-Command', script], big);
  // Windows gives no other process's working folder without native code: the command line only.
  return readWindowsProcesses(stdout).map(({ pid, command }) => ({ pid, command }));
}

async function linuxCwds(): Promise<Map<number, string>> {
  const cwds = new Map<number, string>();
  for (const name of await readdir('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    // Another account's process, or one that just ended, is skipped: its command line still counts.
    const cwd = await readlink(join('/proc', name, 'cwd')).catch(() => undefined);
    if (cwd) cwds.set(Number(name), cwd);
  }
  return cwds;
}

async function macCwds(): Promise<Map<number, string>> {
  const { stdout } = await run('lsof', ['-n', '-P', '-d', 'cwd', '-Fpn'], big).catch(
    // lsof exits 1 when some processes cannot be read; what it printed still counts.
    (error: { stdout?: string }) => {
      if (typeof error.stdout === 'string' && error.stdout) return { stdout: error.stdout };
      throw error;
    },
  );
  const cwds = new Map<number, string>();
  let pid = 0;
  for (const line of stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid) cwds.set(pid, line.slice(1));
  }
  return cwds;
}

async function posix(): Promise<ProcessPlace[]> {
  const [{ stdout }, cwds] = await Promise.all([
    run('ps', ['-A', '-o', 'pid=,args='], big),
    process.platform === 'linux' ? linuxCwds() : macCwds(),
  ]);
  return stdout.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!match) return [];
    const pid = Number(match[1]);
    const cwd = cwds.get(pid);
    return [{ pid, command: match[2] ?? '', ...(cwd ? { cwd } : {}) }];
  });
}

/** Every process this account can see; throws when the table cannot be read. */
export const processPlaces = (): Promise<ProcessPlace[]> =>
  process.platform === 'win32' ? windows() : posix();

const escaped = (text: string) => text.replace(/[.*+?^$|()[\]{}\\]/g, '\\$&');

const windowsCase = (text: string, win: boolean) => {
  const slashes = text.replaceAll('\\', '/');
  return win ? slashes.toLowerCase() : slashes;
};

/**
 * The folders of `paths` that some process other than this one holds: its working folder is the
 * folder or inside it, or its command line names the folder (followed by a separator, a quote,
 * a space or the end, so `C-001` never matches `C-0012`).
 */
export function pathsHeld(
  paths: readonly string[],
  places: readonly ProcessPlace[],
  self = process.pid,
  win = process.platform === 'win32',
): Set<string> {
  const held = new Set<string>();
  for (const path of paths) {
    const folder = windowsCase(path, win).replace(/\/+$/, '');
    const named = new RegExp(`${escaped(folder)}(?![\\w.-])`);
    const holds = (place: ProcessPlace) => {
      if (place.pid === self) return false;
      const cwd = place.cwd && windowsCase(place.cwd, win);
      if (cwd && (cwd === folder || cwd.startsWith(`${folder}/`))) return true;
      return named.test(windowsCase(place.command, win));
    };
    if (places.some(holds)) held.add(path);
  }
  return held;
}
