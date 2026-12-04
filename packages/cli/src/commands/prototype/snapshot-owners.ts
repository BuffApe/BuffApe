// Who listens on a port. A run's servers are trusted only when every listener on a server's port
// belongs to that server's own process tree: Expo does not exit when its port is already taken
// (it binds beside the other listener), so the port alone proves nothing.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const read = async (file: string, args: string[]) =>
  (await run(file, args, { encoding: 'utf8', windowsHide: true, timeout: 30_000 })).stdout;

/** The two lookups, one per platform; tests give their own. */
export interface Owners {
  /** The process ids listening (TCP) on `port`, on any address. */
  listeners(port: number): Promise<number[]>;
  /** `pid` and every process below it. */
  tree(pid: number): Promise<Set<number>>;
}

/**
 * `netstat -ano` lines: `TCP  127.0.0.1:5173  0.0.0.0:0  LISTENING  4242`. The state word is
 * translated by the system's language, so a listener is told by its foreign address (`0.0.0.0:0`,
 * `[::]:0`): a connection in progress has a real one.
 */
export function parseNetstat(text: string, port: number): number[] {
  const pids: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().split(/\s+/);
    if (cells[0] !== 'TCP' || !/^(0\.0\.0\.0|\[::\]|\*):0$/.test(cells[2] ?? '')) continue;
    if (cells[1]?.endsWith(`:${port}`)) pids.push(Number(cells[4]));
  }
  return pids;
}

/** `lsof -Fp` lines: `p4242`. */
export function parseLsof(text: string): number[] {
  return text
    .split(/\r?\n/)
    .filter((line) => /^p\d+$/.test(line))
    .map((line) => Number(line.slice(1)));
}

/**
 * `pid ppid` pairs, one per line, from either platform's process table. With `starts` (each
 * process's start, in milliseconds), a child counts only when it started at or after its parent:
 * Windows keeps a dead parent's id on its children, and that id can be given to a later process.
 */
export function descendants(
  table: string,
  root: number,
  starts?: ReadonlyMap<number, number>,
): Set<number> {
  const children = new Map<number, number[]>();
  for (const line of table.split(/\r?\n/)) {
    const [pid, parent] = line.trim().split(/\s+/).map(Number);
    if (pid === undefined || parent === undefined || Number.isNaN(pid) || Number.isNaN(parent))
      continue;
    children.set(parent, [...(children.get(parent) ?? []), pid]);
  }
  const tree = new Set([root]);
  const later = (child: number, parent: number) => {
    const [mine, theirs] = [starts?.get(child), starts?.get(parent)];
    return mine === undefined || theirs === undefined || mine >= theirs;
  };
  for (const pid of tree)
    for (const child of children.get(pid) ?? []) if (later(child, pid)) tree.add(child);
  return tree;
}

const windows: Owners = {
  async listeners(port) {
    // Both address families: a listener on [::] beside the server's 127.0.0.1 counts too.
    return parseNetstat(await read('netstat', ['-ano']), port);
  },
  async tree(pid) {
    const script =
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }';
    return descendants(await read('powershell', ['-NoProfile', '-Command', script]), pid);
  },
};

const posix: Owners = {
  async listeners(port) {
    // lsof exits 1 when nothing listens: an empty answer, not a failure.
    const text = await read('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']).catch(
      (error: { code?: number; stdout?: string }) => {
        if (error.code === 1) return error.stdout ?? '';
        throw error;
      },
    );
    return parseLsof(text);
  },
  async tree(pid) {
    return descendants(await read('ps', ['-A', '-o', 'pid=,ppid=']), pid);
  },
};

export const systemOwners: Owners = process.platform === 'win32' ? windows : posix;

/** Who has the port: `ours`, `foreign` (a listener outside the tree, or none), or `failed` (no answer). */
export async function portOwner(
  port: number,
  pid: number,
  owners: Owners = systemOwners,
): Promise<'ours' | 'foreign' | 'failed'> {
  try {
    const [listening, tree] = await Promise.all([owners.listeners(port), owners.tree(pid)]);
    return listening.length > 0 && listening.every((owner) => tree.has(owner)) ? 'ours' : 'foreign';
  } catch {
    return 'failed';
  }
}

/**
 * Whether the port is the server's own: at least one listener, and every listener inside the
 * process tree of `pid`. A lookup that fails is "no".
 */
export async function ownsPort(
  port: number,
  pid: number,
  owners: Owners = systemOwners,
): Promise<boolean> {
  return (await portOwner(port, pid, owners)) === 'ours';
}
