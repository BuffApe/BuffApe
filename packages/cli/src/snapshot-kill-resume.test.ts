import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { isLinkedCheckout } from './commands/prototype/snapshot-env.ts';
import { descendants } from './commands/prototype/snapshot-owners.ts';
import {
  holdsPath,
  processTable,
  reapable,
  type ServerProcess,
  startTime,
} from './commands/prototype/snapshot-server-record.ts';
import { gitFolders } from './commands/prototype/snapshot-slots.ts';
import { snapshotProgressDirectory } from './commands/prototype/validation.ts';
import { playgroundRun } from './test/playground-run-lock.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

// The real thing: `ape prototype snapshot` on the playground's own servers, stopped half way by a
// hard kill (a crash) and by Ctrl+C, then started again. Offline: the playground serves itself, so
// it needs a linked worktree with its own install (a main checkout's `--scene` needs `ape dev`).
// Heavy: it takes the playground's run lock, so it never races the other real playground runs.
const root = resolve(import.meta.dirname, '../../../apps/playground');
const worktree = resolve(root, '../..');
const linked = isLinkedCheckout(root) && existsSync(join(root, '../../node_modules/.modules.yaml'));
const ape = resolve(import.meta.dirname, '../bin/ape.mjs');
const snapshots = join(root, 'prototype', 'snapshots');
// Windows has no SIGINT to send to another process (Node's kill terminates it): Ctrl+C reaches Node
// as the SIGINT event, which this hook raises when the test asks, over a channel that keeps nothing alive.
const ctrlC = `data:text/javascript,process.on('message',(m)=>{if(m==='SIGINT')process.emit('SIGINT')});process.channel?.unref()`;
const args = [
  '--import',
  ctrlC,
  ape,
  'prototype',
  'snapshot',
  '--scene',
  // Six scenes: two before the kill, two before Ctrl+C, two after.
  'signup-sign-in*,signup-form*',
  '--pages',
  '1',
];
const git = (...rest: string[]) =>
  execFileSync('git', rest, { cwd: root, encoding: 'utf8' }).trim();

// The command runs as a person runs it: none of the test runner's own variables.
const outside = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/^(VITEST|__VITEST|NODE_ENV$|TEST$|CI$)/.test(key),
  ),
);

interface Started {
  child: ChildProcess;
  lines: string[];
  done: Promise<number | null>;
}

function start(): Started {
  const lines: string[] = [];
  // POSIX: its own process group, so what it leaves behind can be found after it is gone.
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...outside, LC_ALL: 'en' },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let rest = '';
  const read = (chunk: Buffer) => {
    rest += chunk.toString();
    const parts = rest.split(/\r?\n/);
    rest = parts.pop() ?? '';
    lines.push(...parts);
  };
  child.stdout?.on('data', read);
  child.stderr?.on('data', read);
  const done = new Promise<number | null>((done) => child.on('close', (code) => done(code)));
  return { child, lines, done };
}

/** Scenes finished so far, as the command prints them (`n` or `n/total`). */
const finished = (lines: readonly string[]) =>
  Math.max(
    0,
    ...lines.map((line) =>
      Number(/^Snapshot: (\d+)(?:\/\d+)? scenes completed/.exec(line)?.[1] ?? 0),
    ),
  );

async function until(run: Started, scenes: number) {
  while (finished(run.lines) < scenes) {
    if (run.child.exitCode !== null) throw new Error(run.lines.join('\n'));
    await new Promise((wait) => setTimeout(wait, 100));
  }
}

/** What is still running below the test's own children (Windows keeps a dead parent's id). */
interface Ran {
  pid: number;
  at: number;
}

/**
 * What is still running below the test's own children: each process started at or after its
 * parent (Windows keeps a dead parent's id, which can be given to another process), and only one
 * whose command line holds this worktree's path.
 */
async function below(runs: readonly Ran[]): Promise<ServerProcess[]> {
  const table = await processTable();
  const pairs = table.map(({ pid, parent }) => `${pid} ${parent}`).join(String.fromCharCode(10));
  const starts = new Map<number, number>();
  for (const { pid, start } of table) {
    const time = startTime(start);
    if (time !== undefined) starts.set(pid, time);
  }
  const roots = runs.filter(({ pid, at }) => {
    const now = starts.get(pid);
    // A live process under a run's id that started well after the run is someone else's.
    if (now !== undefined && now > at + 5_000) return false;
    starts.set(pid, now ?? at - 5_000);
    return true;
  });
  const tree = new Set(roots.flatMap(({ pid }) => [...descendants(pairs, pid, starts)]));
  for (const { pid } of runs) tree.delete(pid);
  return table.filter((entry) => tree.has(entry.pid) && holdsPath(entry.command, worktree));
}

function stop(pids: readonly number[]) {
  for (const pid of pids)
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Gone already.
    }
}

/** The dev servers the snapshot recorded beside the worktree's lock. */
function recorded(): ServerProcess[] {
  try {
    const file = join(gitFolders(root).worktree, 'ape-snapshot-servers.json');
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

/** Set a developer's folder aside for the test, and put it back after. */
function setAside(path: string, spare: string) {
  if (!existsSync(path)) return () => rmSync(path, { recursive: true, force: true });
  renameSync(path, spare);
  return () => {
    rmSync(path, { recursive: true, force: true });
    renameSync(spare, path);
  };
}

/** The report's scenes and findings, and each screenshot's bytes. */
function published(commit: string) {
  const folder = join(snapshots, commit);
  const report = JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8'));
  const shots = readdirSync(folder)
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map((name) => [
      name,
      createHash('sha256')
        .update(readFileSync(join(folder, name)))
        .digest('hex'),
    ]);
  const scenes = report.scenes.map(({ retried: _, ...scene }: Record<string, unknown>) => scene);
  return { scenes, problems: report.problems, hints: report.hints, shots };
}

it.skipIf(!linked || (process.env.CI === undefined && !chromiumInstalled))(
  'a snapshot killed half way, and one stopped with Ctrl+C, draw only the remainder when started again',
  () => playgroundRun(root, killAndResume),
  1_800_000,
);

async function killAndResume() {
  const commit = git('rev-parse', '--short', 'HEAD');
  const progress = snapshotProgressDirectory(root, git('rev-parse', '--show-prefix'));
  const spare = join(root, '../../.ape', `kill-resume-${process.pid}`);
  mkdirSync(spare, { recursive: true });
  const restore = [
    setAside(progress, join(spare, 'journal')),
    setAside(join(snapshots, commit), join(spare, 'snapshot')),
  ];
  const before = existsSync(snapshots) ? new Set(readdirSync(snapshots)) : new Set<string>();
  const pids: Ran[] = [];
  let crashedServers: ServerProcess[] = [];
  const run = async (stop?: { after: number; how: 'kill' | 'interrupt' }) => {
    const started = start();
    pids.push({ pid: started.child.pid as number, at: Date.now() });
    if (stop) {
      await until(started, stop.after);
      if (stop.how === 'kill') started.child.kill('SIGKILL');
      else if (process.platform === 'win32') started.child.send('SIGINT');
      else started.child.kill('SIGINT');
    }
    return { ...started, code: await started.done };
  };
  try {
    // An uninterrupted run, to compare with.
    const whole = await run();
    const total = finished(whole.lines);
    expect(total, whole.lines.join('\n')).toBe(6);
    expect(existsSync(progress)).toBe(false);
    const reference = published(commit);
    rmSync(join(snapshots, commit), { recursive: true, force: true });

    const crashed = await run({ after: 2, how: 'kill' });
    const kept = finished(crashed.lines);
    expect(existsSync(join(snapshots, commit))).toBe(false);
    // A hard kill cannot stop the servers: they are recorded, and still running.
    crashedServers = recorded();
    expect(reapable(crashedServers, await processTable(), root).length).toBeGreaterThan(0);
    const resumed = await run({ after: kept + 2, how: 'interrupt' });
    expect(resumed.lines, resumed.lines.join('\n')).toContain(
      `Snapshot: ${kept}/${total} scenes completed.`,
    );
    // The next run stopped them: none of the recorded processes is still the same one.
    expect(reapable(crashedServers, await processTable(), root)).toEqual([]);
    const stopped = finished(resumed.lines);
    const last = await run();
    expect(last.lines, last.lines.join('\n')).toContain(
      `Snapshot: ${stopped}/${total} scenes completed.`,
    );
    expect(finished(last.lines)).toBe(total);
    // Each scene drawn prints one line; a continued run first prints the scenes it found.
    const draws = (lines: readonly string[], continued: boolean) =>
      lines.filter((line) => /^Snapshot: \d+(?:\/\d+)? scenes completed/.test(line)).length -
      (continued ? 1 : 0);
    const counts = [
      draws(whole.lines, false),
      draws(crashed.lines, false),
      draws(resumed.lines, true),
      draws(last.lines, true),
    ];
    process.stderr.write(`Draws: whole, killed, Ctrl+C, last = ${counts.join(', ')}\n`);
    expect(counts).toEqual([total, kept, stopped - kept, total - stopped]);
    expect(published(commit)).toEqual(reference);
    // Nothing is left: no journal, no partial folder, no server record, no browser or server.
    expect(existsSync(progress)).toBe(false);
    expect(readdirSync(snapshots).filter((name) => name.startsWith(`${commit}.`))).toEqual([]);
    expect(recorded()).toEqual([]);
    expect(await below(pids)).toEqual([]);
  } finally {
    // Only what this test's own runs started: their trees, and the crash's recorded servers.
    stop((await below(pids)).map((entry) => entry.pid));
    stop(reapable(crashedServers, await processTable(), root));
    for (const name of readdirSync(snapshots))
      if (!before.has(name)) rmSync(join(snapshots, name), { recursive: true, force: true });
    for (const put of restore) put();
    rmSync(spare, { recursive: true, force: true });
  }
}
