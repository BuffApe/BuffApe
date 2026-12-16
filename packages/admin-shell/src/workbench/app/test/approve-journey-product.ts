// A real Git product for the one-press Approve journey, and the one outside process it stands in
// for: the screen-capture child, which writes its report and images where the real one does.
import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

interface Spec {
  program: string;
  args: string[];
  validationCommit?: string;
}
type Start = (spec: Spec, cwd: string, ...rest: unknown[]) => ChildProcess;

// A 1×1 PNG: the check's screenshots are files the save commits, not pictures anyone reads here.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function put(root: string, path: string, text: string | Buffer) {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
}

/** A product with one planned change, its prototype committed, and the agent's edit unsaved. */
export function journeyProduct() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-journey-')));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-qb', 'main');
  for (const [key, value] of Object.entries({
    'user.name': 'Owner',
    'user.email': 'owner@example.test',
    'commit.gpgsign': 'false',
    'core.hooksPath': '.no-hooks',
    'core.autocrlf': 'false',
  }))
    git('config', key, value);
  put(root, '.gitignore', '.trees/\n.ape/\nnode_modules/\n');
  put(root, 'buffcore.config.ts', 'export default {};\n');
  put(
    root,
    'plan/changes/C-001-first.md',
    '---\nid: C-001\ntitle: First\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen:\n  - pnpm verify\n---\nFirst.\n',
  );
  put(root, 'prototype/home.tsx', 'export default function Home() { return null; }\n');
  put(root, 'prototype/scenes.ts', "export default { scenes: [{ key: 'home' }] };\n");
  git('add', '.');
  git('commit', '-qm', 'fixture');
  // What the agent wrote and nobody saved yet.
  const agentFile = 'prototype/views.ts';
  put(root, agentFile, "export const views = ['home'];\n");
  return { root, agentFile };
}

/** Every command runs for real except `ape prototype snapshot`, whose child writes what it would. */
export function journeyStart(real: Start, started: string[]): Start {
  return (spec, cwd, ...rest) => {
    started.push(spec.args.join(' '));
    if (spec.program !== 'ape' || spec.args[0] !== 'prototype' || spec.args[1] !== 'snapshot')
      return real(spec, cwd, ...rest);
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      pid: undefined,
    }) as unknown as ChildProcess;
    setImmediate(() => {
      const hash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd,
        encoding: 'utf8',
      }).trim();
      const folder = spec.validationCommit
        ? `.git/ape-validation/${spec.validationCommit}/snapshots/${hash}`
        : `prototype/snapshots/${hash}`;
      put(
        cwd,
        `${folder}/report.json`,
        JSON.stringify({
          commit: hash,
          createdAt: new Date().toISOString(),
          dirty: false,
          scenes: [{ key: 'home', title: 'Home', screenshots: { light: 'home.png' } }],
          problems: [],
        }),
      );
      put(cwd, `${folder}/data.json`, JSON.stringify({ records: [], relationships: [] }));
      put(cwd, `${folder}/home.png`, png);
      const done = { ok: true, folder, commit: hash, remade: false, scene: null, problems: [] };
      child.stdout?.emit('data', Buffer.from(JSON.stringify(done)));
      child.emit('close', 0);
    });
    return child;
  };
}
