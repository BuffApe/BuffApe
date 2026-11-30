import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { devPorts, findRoot, loadEnv } from '../project.ts';

/** One running process: its id, its parent's id, and the command that started it. */
export interface Proc {
  pid: number;
  ppid: number;
  command: string;
}

/** Process IDs listening on these TCP ports (IPv4 and IPv6). */
function listeners(ports: readonly number[]): number[] {
  if (process.platform === 'win32') {
    const out = execFileSync('netstat', ['-ano'], { encoding: 'utf8' });
    const pids = out.split(/\r?\n/).flatMap((line) => {
      const [, local, , state, pid] = line.trim().split(/\s+/);
      const port = Number(local?.split(':').pop());
      return state === 'LISTENING' && ports.includes(port) ? [Number(pid)] : [];
    });
    return [...new Set(pids)];
  }
  const args = ['-t', '-sTCP:LISTEN', ...ports.flatMap((p) => ['-i', `tcp:${p}`])];
  const out = spawnSync('lsof', args, { encoding: 'utf8' }).stdout ?? '';
  return [...new Set(out.split('\n').filter(Boolean).map(Number))];
}

/**
 * Windows' process table as PowerShell writes it (`ConvertTo-Json`). A command line can hold raw
 * control characters, which PowerShell leaves unescaped and JSON refuses inside a string: they
 * become spaces, which do no harm to what `owner` matches.
 */
export function readWindowsProcesses(json: string): Proc[] {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
  const rows = JSON.parse(json.replace(/[\u0000-\u001f]/g, ' ')) as {
    ProcessId: number;
    ParentProcessId: number;
    CommandLine: string | null;
  }[];
  return rows.map((r) => ({
    pid: r.ProcessId,
    ppid: r.ParentProcessId,
    command: r.CommandLine ?? '',
  }));
}

/** Every running process, with its parent and command line. */
function processes(): Proc[] {
  if (process.platform === 'win32') {
    const script =
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress';
    const out = execFileSync('powershell', ['-NoProfile', '-Command', script], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return readWindowsProcesses(out);
  }
  const out = spawnSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' }).stdout ?? '';
  return out.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    return match
      ? [{ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] ?? '' }]
      : [];
  });
}

const APE_DEV = /\bape(\.mjs)?["']?\s+dev\b/;

/** A process and the ones above it, nearest first. */
function lineage(pid: number, table: readonly Proc[]): Proc[] {
  const byPid = new Map(table.map((p) => [p.pid, p]));
  const chain: Proc[] = [];
  const seen = new Set<number>();
  for (let p = byPid.get(pid); p && !seen.has(p.pid); p = byPid.get(p.ppid)) {
    seen.add(p.pid);
    chain.push(p);
  }
  return chain;
}

/**
 * What to stop for a server on one of the product's ports: the `ape dev` that started it,
 * highest up, so its watchers (`tsx watch` would restart the server) and the other servers stop
 * with it; the server alone when no `ape dev` started it. The port says whose server it is, so
 * nothing above `ape dev` (a terminal, an editor, an agent) is ever stopped.
 */
export function owner(pid: number, table: readonly Proc[]): number {
  let top = pid;
  for (const p of lineage(pid, table)) if (APE_DEV.test(p.command)) top = p.pid;
  return top;
}

/**
 * Whether a server was started from this checkout: its command line, or one between it and its
 * `ape dev`, names the checkout's folder. A port in a copied `.env` can be another checkout's;
 * that server is left running. A checkout nested inside this one (BuffCore's `.ape/wt/<slice>`
 * worktrees) is another checkout.
 */
export function startedFrom(checkout: string, pid: number, table: readonly Proc[]): boolean {
  const flat = (text: string) => text.replaceAll('\\', '/').toLowerCase();
  const home = `${flat(checkout)}/`;
  const top = owner(pid, table);
  const chain = lineage(pid, table);
  return chain
    .slice(0, chain.findIndex((p) => p.pid === top) + 1)
    .some((p) => flat(p.command).replaceAll(`${home}.ape/`, '').includes(home));
}

/** The folder the product's tools are installed in: its workspace root (BuffCore's playground sits in `apps/playground`). */
function checkoutOf(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dirname(dir) === dir) return root;
  }
}

/** Stop a process and everything it started. */
function kill(pid: number, table: readonly Proc[]): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  const tree = [pid];
  for (let i = 0; i < tree.length; i++)
    for (const p of table) if (p.ppid === tree[i]) tree.push(p.pid);
  for (const id of tree.reverse()) {
    try {
      process.kill(id, 'SIGTERM');
    } catch {
      // already gone
    }
  }
}

/** What `ape dev` started (`.ape/dev.json`): itself and each process's shell, with its command. */
export interface DevRecord {
  pid: number;
  children: { pid: number; command: string; name?: string; exitCode?: number; signal?: string }[];
}

export const devRecordFile = (root: string) => join(root, '.ape', 'dev.json');

/**
 * The recorded processes still running: `ape dev` itself, and each child whose command line still
 * holds its command (a process id Windows gave to something else since is left alone). A worker
 * holds no port, and a child whose `ape dev` was closed with its terminal has no `ape dev` above
 * it: the record finds both.
 */
export function recorded(record: DevRecord | undefined, table: readonly Proc[]): number[] {
  if (!record) return [];
  const live = (pid: number, ok: (command: string) => boolean) =>
    table.some((p) => p.pid === pid && ok(p.command));
  return [
    ...(live(record.pid, (c) => APE_DEV.test(c)) ? [record.pid] : []),
    ...record.children
      .filter(
        (c) =>
          c.exitCode === undefined &&
          c.signal === undefined &&
          live(c.pid, (cmd) => cmd.includes(c.command)),
      )
      .map((c) => c.pid),
  ];
}

export function readDevRecord(root: string): DevRecord | undefined {
  try {
    return JSON.parse(readFileSync(devRecordFile(root), 'utf8')) as DevRecord;
  } catch {
    return undefined;
  }
}

/**
 * This checkout's development processes: the `ape dev` above each server on its ports (or the
 * server alone), and what `ape dev` recorded; `others` listen on those ports for another checkout.
 */
export function findDev(root: string) {
  const { api, admin, app } = devPorts(loadEnv(root));
  const ports = [api, admin, app];
  const pids = listeners(ports);
  const record = readDevRecord(root);
  const table = pids.length > 0 || record ? processes() : [];
  const checkout = checkoutOf(root);
  const serving = pids.filter((pid) => startedFrom(checkout, pid, table));
  const mine = [
    ...new Set([...serving.map((pid) => owner(pid, table)), ...recorded(record, table)]),
  ];
  const others = pids.filter((pid) => !serving.includes(pid));
  return { ports, checkout, table, mine, others };
}

/** Refuse while this checkout's `ape dev` runs (Windows holds its files open: pnpm fails midway). */
export function refuseWhileDev(root: string, what: string): void {
  if (findDev(root).mine.length > 0)
    throw new Error(
      `ape dev is running: stop it first (ape stop, or Ctrl+C where it runs), then run ape ${what} again. Nothing changed.`,
    );
}

/** The processes left, after `kill`, once they are gone or `tries` checks half a second apart. */
async function settle(root: string, tries = 20) {
  let left = findDev(root);
  for (let i = 1; i < tries && left.mine.length > 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    left = findDev(root);
  }
  return left;
}

/**
 * `ape stop`: stop this checkout's API, admin console, web app and workers, whatever started them:
 * the processes listening on its ports (`APE_API_PORT` and the ports in `APE_ADMIN_URL` and
 * `APE_APP_URL`) with the `ape dev` above them, and what `ape dev` recorded, each with everything
 * it started. It says stopped once they are gone; else what still runs (exit 1). A server on one
 * of those ports that another checkout started is left running. Docker services keep running.
 */
export async function stop(): Promise<void> {
  const root = findRoot();
  const found = findDev(root);
  const { ports, checkout } = found;
  for (const pid of found.mine) kill(pid, found.table);
  const left = found.mine.length > 0 ? await settle(root) : found;
  if (left.mine.length > 0) {
    const named = left.table.filter((p) => left.mine.includes(p.pid));
    console.log(
      `Still running: ${named.map((p) => `process ${p.pid} (${p.command.slice(0, 80)})`).join(', ')}.`,
    );
    process.exitCode = 1;
  } else {
    rmSync(devRecordFile(root), { force: true });
    console.log(
      found.mine.length > 0
        ? `Stopped: nothing of ${checkout} runs on ports ${ports.join(', ')}, workers included.`
        : `Nothing of ${checkout} running on ports ${ports.join(', ')}.`,
    );
  }
  if (left.others.length > 0) {
    console.log(
      `Left running: process ${left.others.join(', ')} listens on one of those ports but was not started from this checkout.`,
    );
  }
}
