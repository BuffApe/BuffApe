import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { brandApprovalRoute } from '../commands/ui/approve.ts';
import type { Start, stopTree } from '../commands/ui/runner.ts';
import { createUiServer, listenLocal, type UiServerOptions } from '../commands/ui/server.ts';
import { writeSnapshotEvidence } from '../commands/ui/snapshot-evidence.ts';
import type { Stack } from '../commands/ui/stack.ts';
import { SnapshotRunner } from './snapshot-runner.ts';

const roots: string[] = [];
const servers: Server[] = [];
export async function clearManualSnapshots() {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const root of roots.splice(0)) {
    if (!root.startsWith(resolve('.ape-fu37-round1-'))) throw new Error('Unexpected fixture');
    rmSync(root, { recursive: true, force: true });
  }
}
/** Whether the process has exited within a second. */
export async function gone(pid: number | undefined): Promise<boolean> {
  if (typeof pid !== 'number' || pid <= 0) throw new Error('No process id');
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((done) => setTimeout(done, 10));
  }
  return false;
}

/** A test's child or grandchild, never left behind on any platform. */
export function endProcess(pid: number | undefined) {
  try {
    if (typeof pid === 'number' && pid > 0) process.kill(pid, 'SIGKILL');
  } catch {
    /* Already gone. */
  }
}

/** A real snapshot child that starts a grandchild, writes its pid, prints a pass and keeps running. */
export const hangingSnapshot = (extra = '') => `
  const { spawn } = require('node:child_process');
  const { mkdirSync, writeFileSync } = require('node:fs');
  const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
  mkdirSync('.ape', { recursive: true }); writeFileSync('.ape/grandchild.pid', String(grandchild.pid));
  console.log(JSON.stringify({ ok: true, remade: false, scene: null, problems: [], folder: 'prototype/snapshots/abcdef0' }));
  ${extra}
  setInterval(() => {}, 1000);
`;

export async function manualSnapshotFixture(
  limits?: UiServerOptions['snapshotLimits'],
  customStart?: Start,
  terminate?: typeof stopTree,
  host: Pick<UiServerOptions, 'signIn' | 'save' | 'saveTimeoutMs'> &
    Partial<Pick<UiServerOptions, 'stack'>> = {},
) {
  const root = realpathSync.native(mkdtempSync(resolve('.ape-fu37-round1-')));
  roots.push(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true,
    }).trim();
  const put = (path: string, text: string, cwd = root) => {
    mkdirSync(join(cwd, path, '..'), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  git('init', '-qb', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '.no-hooks');
  put('.gitignore', '.trees/\n.ape/\n');
  put('buffcore.config.ts', 'export default {};');
  put('prototype/scenes.ts', 'export default { scenes: [] };');
  for (const change of ['C-001', 'C-002'])
    put(
      `plan/changes/${change}-first.md`,
      `---\nid: ${change}\ntitle: First\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen:\n  - pnpm verify\n---\nFirst.\n`,
    );
  put('source.ts', 'export const value = 1;');
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  commit();
  let failed = false;
  let selectedCompletes = false;
  let reportFailed = false;
  let hang = false;
  let flood = false;
  const started: { cwd: string; spec: Parameters<SnapshotRunner['run']>[1] }[] = [];
  const killed: ChildProcess[] = [];
  let reportFile = '';
  let runningChild: ChildProcess | undefined;
  const runner = new SnapshotRunner(
    root,
    customStart ??
      ((spec, cwd) => {
        started.push({ spec, cwd });
        const child = Object.assign(new EventEmitter(), {
          stdout: new PassThrough(),
          stderr: new PassThrough(),
          exitCode: null,
          pid: undefined,
        }) as unknown as ChildProcess;
        runningChild = child;
        setImmediate(() => {
          if (spec.args.includes('version')) {
            child.emit('close', 0);
            return;
          }
          const hash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
            cwd,
            encoding: 'utf8',
          }).trim();
          const folder = spec.validationCommit
            ? `.git/ape-validation/${spec.validationCommit}/snapshots/${hash}`
            : `prototype/snapshots/${hash}`;
          reportFile = join(cwd, folder, 'report.json');
          const selected = spec.args.flatMap((arg, i) =>
            arg === '--scene' ? [spec.args[i + 1] as string] : [],
          );
          const picked = selected.length > 1 ? selected : (selected[0] ?? null);
          const scene = selectedCompletes ? null : picked;
          const scenes = (selectedCompletes ? ['home', 'notes-empty'] : ['home']).map((key) => ({
            key,
            screenshots: failed && key === 'notes-empty' ? {} : { light: `${key}.png` },
          }));
          if (picked && selectedCompletes && existsSync(reportFile))
            scenes[0] = JSON.parse(readFileSync(reportFile, 'utf8')).scenes[0];
          const problems =
            failed || reportFailed
              ? [{ scene: 'notes-empty', detail: 'contrast', check: 'contrast' }]
              : [];
          put(
            `${folder}/report.json`,
            JSON.stringify({
              commit: hash,
              createdAt: new Date().toISOString(),
              dirty: false,
              ...(scene === null ? {} : { scene }),
              scenes,
              problems,
            }),
            cwd,
          );
          put(`${folder}/data.json`, JSON.stringify({ records: [], relationships: [] }), cwd);
          child.stdout?.emit(
            'data',
            Buffer.from(
              JSON.stringify({
                ok: !failed,
                folder,
                commit: hash,
                remade: false,
                scene,
                problems: failed ? problems : [],
              }),
            ),
          );
          if (flood) child.stderr?.emit('data', Buffer.alloc(4096, 'x'));
          if (!hang) child.emit('close', failed ? 1 : 0);
        });
        return child;
      }),
    Date.now,
    (child, group, force) => {
      killed.push(child);
      if (terminate) terminate(child, group, force);
      else child.emit('close', 1);
    },
  );
  const server = createUiServer({
    ...host,
    token: 'fixture',
    product: 'Fixture',
    script: async () => '',
    runner,
    routes: [brandApprovalRoute(root)],
    stack:
      host.stack ?? ({ info: () => ({ answers: { app: true, admin: true, api: true } }) } as Stack),
    plan: () => ({
      changes: ['C-001', 'C-002'].map((id) => ({
        id,
        title: 'First',
        type: 'feature',
        milestone: 'First',
      })),
      seeds: [],
      prototypeHome: true,
    }),
    ...(limits ? { snapshotLimits: limits } : {}),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = async (path: string, body: unknown) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { 'x-ape-token': 'fixture', origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const read = async (change = 'C-001') =>
    (await call('/api/prototype/snapshot', { action: 'read', change })).body;
  const start = async (change = 'C-001') => {
    const current = await read(change);
    return call('/api/prototype/snapshot', { action: 'start', change, source: current.source });
  };
  const finish = async (change = 'C-001') => {
    for (let i = 0; i < 100; i++) {
      const current = await read(change);
      if (current.status !== 'running') return current;
      await new Promise((done) => setTimeout(done, 10));
    }
    throw new Error('Snapshot did not settle');
  };
  return {
    root,
    server,
    port,
    git,
    put,
    commit,
    started,
    killed,
    progress: (text: string) => runningChild?.stderr?.emit('data', Buffer.from(text)),
    end: (code = 0) => runningChild?.emit('close', code),
    scenes: (count: number) => {
      const report = JSON.parse(readFileSync(reportFile, 'utf8'));
      report.scenes = Array.from({ length: count }, (_, i) => ({
        key: `scene-${i}`,
        screenshots: { light: `scene-${i}.png` },
      }));
      writeFileSync(reportFile, JSON.stringify(report));
    },
    call,
    read,
    start,
    finish,
    runner,
    failed: (value: boolean) => {
      failed = value;
    },
    completeSelection: () => {
      selectedCompletes = true;
    },
    reportFailed: () => {
      reportFailed = true;
    },
    hang: (cap = false) => {
      hang = true;
      flood = cap;
    },
    /** The pid the hanging snapshot child wrote for its grandchild. */
    grandchild: async () => {
      const file = join(root, '.ape/grandchild.pid');
      for (let i = 0; i < 100 && !existsSync(file); i++)
        await new Promise((done) => setTimeout(done, 10));
      return Number(readFileSync(file, 'utf8'));
    },
    evidence: () =>
      writeSnapshotEvidence(root, {
        commit: git('rev-parse', 'HEAD'),
        result: 'passed',
        at: new Date().toISOString(),
      }),
    linked: () => {
      const tree = join(root, '.trees/C-001');
      git('worktree', 'add', '-qb', 'change/C-001-first', tree);
      return realpathSync.native(tree);
    },
    changeReport: () => {
      const report = JSON.parse(readFileSync(reportFile, 'utf8'));
      report.design = 'changed';
      writeFileSync(reportFile, JSON.stringify(report));
    },
  };
}
