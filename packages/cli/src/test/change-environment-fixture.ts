import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ManifestView } from '../commands/change.ts';

export const roots: string[] = [];
export const sentinel = 'fu28-private-sentinel-c41f871d';
export const values = {
  FU28_SECRET: sentinel,
  DATABASE_URL: 'postgres://fixture:fixture@192.0.2.1/test',
  REDIS_URL: 'redis://192.0.2.2',
  APE_AUTH_SECRET: `${sentinel}auth`,
  APE_ENCRYPTION_KEY: `${sentinel}key`,
};
export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true }).trim();
export const put = (root: string, file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
export const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
};
export const inventory: ManifestView = {
  modules: [],
  screens: { app: [], admin: [] },
  services: { processes: [] },
};

export function product(prototype = false) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-fu28-')));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  git(root, 'config', 'commit.gpgsign', 'false');
  put(root, '.gitignore', '.ape/\n.env\n');
  put(root, 'package.json', '{"type":"module"}');
  put(root, '.env.example', 'FU28_EXAMPLE=worktree-example\n');
  put(root, 'buffcore.config.ts', 'export default {};');
  if (prototype) put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  put(
    root,
    'src/app.ts',
    'export default { product: { name: "Fixture", buffcore: "0.8.0", platforms: ["web"], locales: ["en"], features: [] }, modules: [] };',
  );
  put(
    root,
    '.env',
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n'),
  );
  commit(root);
  const tree = join(root, '.ape', 'worktrees', 'C-001');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-first', tree);
  put(
    tree,
    'plan/changes/C-001-first.md',
    `---\nid: C-001\ntitle: First\nmilestone: M1\ntype: feature\ntouches: {}\ndoneWhen:\n  - node probe.cjs\n  - pnpm ape prototype snapshot\n---\nFirst change.\n`,
  );
  put(
    tree,
    'probe.cjs',
    `const e = process.env; if (e.FU28_EXAMPLE !== 'worktree-example' || ['FU28_SECRET', 'DATABASE_URL', 'REDIS_URL', 'APE_AUTH_SECRET', 'APE_ENCRYPTION_KEY'].some(k => e[k])) process.exit(7); console.log('isolated');`,
  );
  commit(tree);
  return { root, tree };
}

export function child() {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
}
export function done(process: ChildProcess, json: unknown, code = 0) {
  process.stdout?.emit('data', JSON.stringify(json));
  process.emit('close', code);
}
export const snapshot = { ok: true, remade: false, scene: null, problems: [] };

export function clearProducts() {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(tmpdir()) && !root.startsWith(realpathSync.native(tmpdir())))
      throw new Error('Outside temporary fixtures');
    rmSync(root, { recursive: true, force: true });
  }
}
