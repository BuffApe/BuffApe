import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Grants } from '../commands/extension/grants.ts';

const base = resolve('.ape/ex2-places');
const roots: string[] = [];
export const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  }).trim();
export function put(root: string, file: string, text: string) {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), text);
}
export const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
};
export const grant = (...hosts: string[]) => ({
  package: '@example/a',
  reads: [],
  hosts,
  places: hosts,
});
export const config = (root: string, grants: Grants) =>
  put(root, 'buffcore.config.ts', `export default ${JSON.stringify({ extensions: grants })};\n`);
export function product(grants: Grants = { a: grant('x.example') }) {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'product-'));
  roots.push(root);
  git(root, 'init', '-qb', 'draft');
  git(root, 'config', 'user.name', 'Local Person');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  config(root, grants);
  put(root, 'package.json', '{"type":"module"}');
  commit(root);
  return root;
}
export function cleanup() {
  for (const root of roots.splice(0)) {
    // Every generated test directory is checked against its fixed workspace base before removal.
    if (resolve(root, '..') !== base) throw new Error('outside test workspace');
    rmSync(root, { recursive: true, force: true });
  }
}
