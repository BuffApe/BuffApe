import { type ChildProcess, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  leftoverFolder,
  leftRunningLine,
  ownFolder,
  reapLeftAgents,
} from './commands/ui/chat/acp/leftovers.ts';
import { commandHash, type Listed, listProcesses } from './commands/ui/chat/acp/listing.ts';
import { killListed, type TreeHost } from './commands/ui/chat/acp/tree.ts';
import { type AcpTurnIo, runAcpTurn } from './commands/ui/chat/acp/turn.ts';
import { baseSpec, cleanUp, fake, folder, turn } from './test/acp-turn-helper.ts';
import { GRANDCHILD } from './test/fake-acp-process.ts';

const bridge = fileURLToPath(new URL('./commands/ui/chat/acp/bridge.ts', import.meta.url));
const started: ChildProcess[] = [];
const grandchildren: number[] = [];
/** The folders of the turns run here: each fake agent and grandchild works in one. */
const cwds: string[] = [];
afterAll(async () => {
  for (const child of started) child.kill('SIGKILL');
  for (const pid of grandchildren) await killOwn(pid);
  await killTurnTrees();
  for (const cwd of cwds)
    rmSync(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  cleanUp();
}, 120_000);

/** A list that waits out a loaded machine: tests only (the bridge's own gives up at 10 s). */
const LIST_TIMEOUT = 60_000;
const slowList = (platform = process.platform, signal?: AbortSignal) =>
  listProcesses(platform, signal, LIST_TIMEOUT);

/**
 * Kills every fake agent and grandchild a turn here left running, proven its own by its command
 * line (the fake agent's script; the grandchild's mark and its turn's folder), retrying until the
 * list shows none of them alive.
 */
async function killTurnTrees() {
  const own = (entry: Listed, cwd: string, pids: { agent?: number; grandchild?: number }) =>
    (entry.pid === pids.agent && entry.line.includes(fake)) ||
    (entry.pid === pids.grandchild && entry.line.includes(GRANDCHILD) && entry.line.includes(cwd));
  for (let tries = 0; tries < 10; tries += 1) {
    const list = await slowList();
    if (!list) continue;
    const doomed = cwds.flatMap((cwd) => {
      const path = join(cwd, 'pids.json');
      if (!existsSync(path)) return [];
      const pids = JSON.parse(readFileSync(path, 'utf8'));
      return list.filter((entry) => own(entry, cwd, pids));
    });
    if (!doomed.length) return;
    killListed(doomed);
    await sleep(500);
  }
}

/** One turn of the fake agent with its tree listed by a test-only host (`slowList` by default). */
async function ownTurn(scenario: string, io: Partial<AcpTurnIo> = {}) {
  const cwd = folder(scenario);
  cwds.push(cwd);
  const lines: Record<string, unknown>[] = [];
  const spec = baseSpec(cwd, join(cwd, 'no-channel'), [fake, scenario]);
  const code = await runAcpTurn(spec, 'Do the thing', {
    write: (line) => lines.push(JSON.parse(line)),
    signal: new AbortController().signal,
    env: process.env,
    grace: 300,
    treePoll: 200,
    treeHost: { list: slowList, kill: killListed },
    // The orphan scenario waits for a noted descendant before it exits.
    noted: (_agent, descendants) => {
      if (descendants.length) writeFileSync(join(cwd, 'noted.json'), JSON.stringify(descendants));
    },
    ...io,
  });
  return { code, cwd, lines };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(test: () => boolean, ms = 30_000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) return false;
    await sleep(100);
  }
  return true;
}
const pidsIn = (cwd: string) =>
  JSON.parse(readFileSync(join(cwd, 'pids.json'), 'utf8')) as { agent: number; grandchild: number };
const bothGone = async (cwd: string) => {
  const { agent, grandchild } = pidsIn(cwd);
  return until(() => !alive(agent) && !alive(grandchild));
};

/** Marks every process these tests start, so cleanup can check a command line before a kill. */
const MARK = `acp-reap-test-${process.pid}`;

/**
 * A process these tests start (it lives until its stdin closes), optionally with a detached child
 * whose pid it prints.
 */
function parent(withChild: boolean) {
  const script = `${
    withChild
      ? `const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '${MARK}'], { stdio: 'ignore', detached: true, windowsHide: true }); c.unref(); console.log(c.pid);`
      : ''
  } process.stdin.resume(); process.stdin.on('end', () => process.exit(0));`;
  const child = spawn(process.execPath, ['-e', script, MARK], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  started.push(child);
  return child;
}

const childOf = (process: ChildProcess) =>
  new Promise<number>((done) =>
    process.stdout?.once('data', (chunk) => {
      const pid = Number(String(chunk).trim());
      grandchildren.push(pid);
      done(pid);
    }),
  );

/** A process as the tree lists it, with the command line checked. */
async function noteOf(pid: number) {
  for (let tries = 0; tries < 50; tries += 1) {
    const entry = (await listProcesses())?.find((item) => item.pid === pid);
    if (entry?.line.includes(MARK))
      return { pid, started: entry.started, command: entry.command, name: entry.name };
    await sleep(100);
  }
  throw new Error(`process ${pid} not listed`);
}

async function deadPid() {
  const dead = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
  await new Promise((done) => dead.once('exit', done));
  return dead.pid as number;
}

/** Kills a process these tests started, only when its command line carries the mark. */
async function killOwn(pid: number) {
  const entry = (await listProcesses())?.find((item) => item.pid === pid);
  if (entry?.line.includes(MARK)) process.kill(pid, 'SIGKILL');
}

/**
 * The bridge script run by node with the tree scenario, optionally under a launcher process, with
 * a temp folder of its own: its leftover file is never in the real per-user folder.
 */
function startBridge(launcher: boolean) {
  const cwd = folder('tree');
  const temp = folder('temp');
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  const specFile = join(cwd, 'spec.json');
  writeFileSync(specFile, JSON.stringify(baseSpec(cwd, 'unused', [fake, 'tree'])));
  const script = `const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ${JSON.stringify([bridge, specFile])}, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, detached: true });
    child.stdin.end('go');
    console.log(child.pid);
    setInterval(() => {}, 1000);`;
  const child = launcher
    ? spawn(process.execPath, ['-e', script], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        env,
      })
    : spawn(process.execPath, [bridge, specFile], {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true,
        env,
      });
  if (!launcher) child.stdin?.end('go');
  started.push(child);
  const bridgePid = launcher
    ? new Promise<number>((done) =>
        child.stdout?.once('data', (chunk) => done(Number(String(chunk).trim()))),
      )
    : Promise.resolve(child.pid as number);
  return { cwd, child, bridgePid, leftovers: leftoverFolder(temp) };
}

describe('the agent and its children are gone', { timeout: 60_000 }, () => {
  it('after a stop', async () => {
    const run = turn({ scenario: 'tree', stopAfter: 2500 });
    const { cwd, lines } = await run;
    cwds.push(cwd);
    expect(lines.at(-1)).toEqual({ fail: 'cancelled' });
    expect(await bothGone(cwd)).toBe(true);
  });

  it('after the agent exits and leaves a detached grandchild', { timeout: 240_000 }, async () => {
    // The agent exits once the grandchild is noted (an event); the lists wait out any load.
    const { cwd, lines } = await ownTurn('orphan');
    expect(existsSync(join(cwd, 'noted.json'))).toBe(true);
    expect(lines.at(-1)).toEqual({ fail: 'crashed' });
    expect(await bothGone(cwd)).toBe(true);
  });

  it('keeps the leftover file when the last list fails (a fake host)', async () => {
    let agent = 0;
    const entry = (pid: number, ppid: number, started: string): Listed => ({
      pid,
      ppid,
      started,
      name: 'node',
      line: `fake ${pid}`,
      command: commandHash(`fake ${pid}`),
    });
    /** Lists the agent and one child while it polls; at the stop, fails or not. */
    const host = (fails: boolean): TreeHost => ({
      list: async (_platform, signal) => {
        await Promise.resolve();
        if (!signal && fails) return null;
        return [entry(agent, process.pid, '100'), entry(2_000_000_001, agent, '101')];
      },
      kill: () => undefined,
    });
    for (const fails of [true, false]) {
      let unreaped = false;
      const { lines } = await ownTurn('basic', {
        treeHost: host(fails),
        started: (pid) => {
          agent = pid;
        },
        unreaped: () => {
          unreaped = true;
        },
      });
      expect(lines.at(-1), String(fails)).toMatchObject({ done: expect.any(Object) });
      expect(unreaped, String(fails)).toBe(fails);
    }
  });

  it('after a silence limit', async () => {
    const { cwd, lines } = await turn({
      scenario: 'tree',
      spec: { limits: { startup: null, setup: null, turn: null, silence: 2000 } },
    });
    cwds.push(cwd);
    expect(lines.at(-1)).toEqual({ fail: 'timeout' });
    expect(await bothGone(cwd)).toBe(true);
  });

  it('after the process that started the bridge goes', async () => {
    const { cwd, child, bridgePid, leftovers } = startBridge(true);
    const pid = await bridgePid;
    expect(await until(() => existsSync(join(cwd, 'pids.json')))).toBe(true);
    child.kill('SIGKILL');
    expect(await bothGone(cwd)).toBe(true);
    expect(await until(() => !alive(pid))).toBe(true);
    expect(existsSync(join(leftovers, `${pid}.json`))).toBe(false);
  });

  it('when the studio reaps what a killed bridge left', async () => {
    const { cwd, child, leftovers } = startBridge(false);
    const file = join(leftovers, `${child.pid}.json`);
    const proven = () =>
      existsSync(file) && typeof JSON.parse(readFileSync(file, 'utf8')).agent?.started === 'string';
    expect(await until(() => existsSync(join(cwd, 'pids.json')) && proven(), 30_000)).toBe(true);
    child.kill('SIGKILL');
    expect(await until(() => !alive(child.pid as number))).toBe(true);
    // On Windows, Node's job object ends a non-detached agent with its bridge: nothing is left.
    const reaped = await reapLeftAgents(leftovers);
    expect(reaped).toBeGreaterThanOrEqual(process.platform === 'win32' ? 0 : 1);
    expect(await bothGone(cwd)).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it('reaps a proven agent and its tree once its bridge is gone, and leaves one whose bridge lives', async () => {
    const left = folder('reap');
    const lone = parent(true);
    const agent = await noteOf(lone.pid as number);
    const child = await childOf(lone);
    const dead = await deadPid();
    const at = new Date().toISOString();
    writeFileSync(
      join(left, '1.json'),
      JSON.stringify({ bridge: { pid: process.pid }, agent, started: at }),
    );
    expect(await reapLeftAgents(left)).toBe(0);
    expect(existsSync(join(left, '1.json'))).toBe(true);
    writeFileSync(
      join(left, '1.json'),
      JSON.stringify({ bridge: { pid: dead }, agent, started: at }),
    );
    // With a console host on Windows.
    expect(await reapLeftAgents(left)).toBeGreaterThanOrEqual(2);
    expect(await until(() => !alive(lone.pid as number) && !alive(child))).toBe(true);
    expect(existsSync(join(left, '1.json'))).toBe(false);
  });

  it('never kills a process whose identity is not proven, and says so (a fake host)', async () => {
    const left = folder('unproven');
    const pid = 2_000_000_003;
    const line = 'node held.js';
    const real: Listed = {
      pid,
      ppid: 1,
      started: '500',
      name: 'node.exe',
      line,
      command: commandHash(line),
    };
    const killed: number[] = [];
    const host: TreeHost = {
      list: async () => [real],
      kill: (doomed) => killed.push(...doomed.map((item) => item.pid)),
    };
    const logged: string[] = [];
    writeFileSync(
      join(left, '2.json'),
      JSON.stringify({
        bridge: { pid: await deadPid() },
        agent: { pid },
        descendants: [
          { pid },
          { pid, started: '1', command: real.command },
          { pid, started: real.started },
          // The pid and start time, but another command: a reused pid is never killed.
          { pid, started: real.started, command: 'another' },
        ],
        started: new Date().toISOString(),
      }),
    );
    expect(await reapLeftAgents(left, (text) => logged.push(text), host)).toBe(0);
    expect(killed).toEqual([]);
    expect(logged).toEqual([leftRunningLine(pid, real.name)]);
    expect(leftRunningLine(7, 'node', 'en')).toBe(
      'ape: left running, identity not proven: pid 7 node',
    );
    expect(leftRunningLine(7, '$&', 'es')).toBe(
      'ape: sigue en marcha, su identidad no está probada: pid 7 $&',
    );
    expect(logged.join('')).not.toContain(line);
    expect(existsSync(join(left, '2.json'))).toBe(false);
  });

  it('never walks a tree from a dead parent: its detached child survives', async () => {
    const left = folder('dead-parent');
    const p = parent(true);
    const pNote = await noteOf(p.pid as number);
    const child = await childOf(p);
    p.stdin?.end();
    expect(await until(() => !alive(p.pid as number))).toBe(true);
    writeFileSync(
      join(left, '4.json'),
      JSON.stringify({ bridge: { pid: await deadPid() }, agent: pNote, started: 'x' }),
    );
    expect(await reapLeftAgents(left, () => undefined)).toBe(0);
    await sleep(500);
    expect(alive(child)).toBe(true);
    await killOwn(child);
  });

  it('reaps the noted descendants of an agent already gone', async () => {
    const left = folder('orphans');
    const lone = parent(false);
    const noted = await noteOf(lone.pid as number);
    const gone = { pid: await deadPid(), started: '1', command: 'x' };
    writeFileSync(
      join(left, '3.json'),
      JSON.stringify({
        bridge: gone,
        agent: gone,
        descendants: [noted],
        started: new Date().toISOString(),
      }),
    );
    expect(await reapLeftAgents(left)).toBeGreaterThanOrEqual(1);
    expect(await until(() => !alive(lone.pid as number))).toBe(true);
    expect(existsSync(join(left, '3.json'))).toBe(false);
  });

  it.runIf(process.platform !== 'win32')(
    'keeps leftovers only in a private folder of its own',
    () => {
      expect(leftoverFolder()).toMatch(/ape-acp-\d+$/);
      const own = join(folder('own'), 'acp');
      expect(ownFolder(own)).toBe(true);
      const loose = join(folder('loose'), 'acp');
      mkdirSync(loose, { mode: 0o755 });
      chmodSync(loose, 0o755);
      expect(ownFolder(loose)).toBe(false);
    },
  );
});
