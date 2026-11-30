// A studio over a real main checkout and a real linked worktree whose snapshot child is a stand-in
// that writes what the CLI writes: a whole run folder (report.json, data.json, design.json and a
// PNG its report hashes), published in the worktree it was started in.
import { type ChildProcess, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Start } from '../commands/ui/runner.ts';
import { manualSnapshotFixture } from './manual-snapshot-fixture.ts';

export const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const write = (file: string, text: Buffer | string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

export interface RunOptions {
  /** Keep the child running after it printed its result. */
  hang?: boolean | ((run: number) => boolean);
  /** The report says the API was a stand-in (as a worktree run's does). */
  standIn?: boolean;
  /** Scenes that called the API. */
  apiScenes?: string[];
  /** Print this and exit 1 instead of passing. */
  fail?: { stderr?: string; json?: object };
  /** Run this in place of the whole run (for example, the CLI's own refusal). */
  instead?: (cwd: string, child: { stdout: PassThrough; stderr: PassThrough }) => Promise<number>;
}

/** What a finished run published in `cwd`: its folder and the files in it. */
export function publishRun(cwd: string, options: RunOptions = {}) {
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
  const folder = `prototype/snapshots/${commit}`;
  const keys = ['home', ...(options.apiScenes ?? [])];
  const png = (key: string) => Buffer.from(`png of ${key} at ${commit}`);
  const scenes = keys.map((key) => {
    write(join(cwd, folder, `${key}.light.png`), png(key));
    return {
      key,
      title: key,
      surface: 'admin',
      frame: 'desktop',
      screenshots: { light: `${commit}/${key}.light.png` },
      screenshotHashes: { light: sha256(png(key)) },
      apiCalls: options.apiScenes?.includes(key) ?? false,
    };
  });
  const report = {
    commit,
    createdAt: new Date().toISOString(),
    dirty: false,
    design: 'd'.repeat(64),
    ...(options.standIn === false ? {} : { api: 'stand-in' }),
    scenes,
    problems: [],
  };
  write(join(cwd, folder, 'report.json'), JSON.stringify(report, null, 2));
  write(join(cwd, folder, 'data.json'), JSON.stringify({ records: [], relationships: [] }));
  write(join(cwd, folder, 'design.json'), JSON.stringify({ hash: 'd'.repeat(64) }));
  return { commit, folder };
}

/** The studio's start function: every child it makes writes its run in the folder it was given. */
export function runStart(options: RunOptions = {}) {
  const started: { cwd: string; args: readonly string[]; environment?: NodeJS.ProcessEnv }[] = [];
  const children: ChildProcess[] = [];
  const start: Start = (spec, cwd) => {
    started.push({ cwd, args: spec.args, environment: spec.environment });
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      pid: undefined,
    }) as unknown as ChildProcess & { stdout: PassThrough; stderr: PassThrough };
    children.push(child);
    setImmediate(async () => {
      if (options.instead) {
        child.emit('close', await options.instead(cwd, child));
        return;
      }
      if (options.fail) {
        child.stderr.emit('data', Buffer.from(options.fail.stderr ?? ''));
        child.stdout.emit('data', Buffer.from(JSON.stringify(options.fail.json ?? { ok: false })));
        child.emit('close', 1);
        return;
      }
      const { commit, folder } = publishRun(cwd, options);
      child.stdout.emit(
        'data',
        Buffer.from(
          JSON.stringify({ ok: true, folder, commit, remade: false, scene: null, problems: [] }),
        ),
      );
      if (!(typeof options.hang === 'function' ? options.hang(children.length) : options.hang))
        child.emit('close', 0);
    });
    return child;
  };
  return { start, started, children };
}

/** A main checkout with a linked worktree for C-001 (PNGs ignored, as in a product). */
export async function linkedFixture(
  options: RunOptions = {},
  host: Parameters<typeof manualSnapshotFixture>[3] = {},
) {
  const run = runStart(options);
  const f = await manualSnapshotFixture(undefined, run.start, undefined, host);
  f.put('.gitignore', '.trees/\n.ape/\nprototype/snapshots/*/*.png\n');
  f.commit();
  const tree = f.linked();
  const inTree = (...args: string[]) =>
    execFileSync('git', args, { cwd: tree, encoding: 'utf8', windowsHide: true }).trim();
  return { ...f, run, tree, inTree };
}
