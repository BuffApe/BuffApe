import { AsyncLocalStorage } from 'node:async_hooks';
import { globSync, readdirSync, realpathSync } from 'node:fs';
import { join, matchesGlob, resolve } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { mergeHoldPath } from '../merge-hold.ts';
import { windowsExampleDenials } from './codex-examples.ts';
import { LINKED_SECRETS, linkedPackages } from './linked.ts';
import {
  APPROVAL_PATH,
  CHAT_PATH,
  COMMAND_PATHS,
  COMMENT_PATH,
  LEVEL_PATHS,
  turnWriteDenials,
} from './permissions.ts';

/** JSON's string escaping is also valid for TOML basic keys, including quotes and backslashes. */
export function codexTrust(folder: string): string {
  return `projects={${JSON.stringify(realpathSync.native(folder))}={trust_level="trusted"}}`;
}

const linkedScans = new AsyncLocalStorage<Map<string, string[]>>();

/** Share a scan between argument construction and shim validation, only for this launch. */
export function withLinkedPermissions<T>(launch: () => T): T {
  return linkedScans.run(new Map(), launch);
}

function linkedSecrets(packages: string): string[] {
  const denied = new Set([join(packages, '.ape/comments')]);
  const pending = [packages];
  while (pending.length) {
    const folder = pending.pop() as string;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.name === 'node_modules') continue;
      if (entry.name === '.ape') {
        denied.add(join(path, 'comments'));
        continue;
      }
      if (entry.name === '.git' || entry.name === '.secrets') {
        denied.add(path);
        continue;
      }
      // Dirent does not classify junctions/symlinks as directories; never follow one.
      if (entry.isDirectory() && !entry.isSymbolicLink()) pending.push(path);
      else if (LINKED_SECRETS.some((pattern) => matchesGlob(entry.name, pattern))) denied.add(path);
    }
  }
  return [...denied].sort();
}

function codexLinked(product: string): string[] {
  const cache = linkedScans.getStore();
  const key = resolve(product);
  const cached = cache?.get(key);
  if (cached) return cached;
  const packages = linkedPackages(product);
  const entries = packages
    ? [
        `${JSON.stringify(packages)}="read"`,
        ...linkedSecrets(packages).map((secret) => `${JSON.stringify(secret)}="deny"`),
      ]
    : [];
  cache?.set(key, entries);
  return entries;
}

/**
 * Every turn denies comments and the approval record; design and validation, which write the
 * product folder, also the change trees (planning writes plan/ only). Codex takes absolute
 * paths only (0.166 rejects read globs), so a nested product's prototype/versions is not
 * named here; Claude's rule covers it. Design/validation expand read paths.
 */
export function codexFilesystem(
  work: Chat['work'],
  folder: string,
  product = folder,
  examples?: string,
): string[] {
  const root = realpathSync.native(folder);
  const bases = [...new Set([root, realpathSync.native(product)])];
  const open = work === 'design' || work === 'validation';
  // A change tree keeps its own copy of the record (git merge main writes it); the product's is guarded.
  const guards = open
    ? bases.flatMap((base) => turnWriteDenials(work).map((path) => join(base, path)))
    : [join(realpathSync.native(product), APPROVAL_PATH)];
  const hold = mergeHoldPath(product);
  const denied = [
    ...windowsExampleDenials,
    ...(examples ? [`${JSON.stringify(examples)}="read"`] : []),
    ...codexLinked(product),
    ...bases.map((base) => `${JSON.stringify(join(base, COMMENT_PATH))}="deny"`),
    ...bases.flatMap((base) =>
      LEVEL_PATHS.map((path) => `${JSON.stringify(join(base, path))}="read"`),
    ),
    ...guards.map((path) => `${JSON.stringify(path)}="read"`),
    ...(hold ? [hold, `${hold}.lock`].map((path) => `${JSON.stringify(path)}="deny"`) : []),
  ].join(',');
  if (!open) return [`permissions.ape.filesystem={${denied}}`];
  const roots = [...COMMAND_PATHS.map((path) => path.replace(/\/\*\*$/, '')), CHAT_PATH];
  const nested = globSync(
    roots.map((path) => `**/${path}`),
    {
      cwd: root,
      exclude: (path) => /(?:^|[/\\])(?:node_modules|\.git|\.ape)[/\\]/.test(path),
    },
  );
  const paths = [...new Set([...roots, ...nested.map((path) => path.replaceAll('\\', '/'))])];
  const entries = paths
    .sort()
    .map((path) => `${JSON.stringify(join(root, path))}="read"`)
    .join(',');
  // Absolute entries leave the product's :workspace_roots deny table untouched, including overlaps.
  return [`permissions.ape.filesystem={${entries},${denied}}`];
}
