import { lstatSync, realpathSync } from 'node:fs';
import { join, posix } from 'node:path';
import { milestoneGit } from './milestone-git.ts';
import {
  type Blocked,
  type BlockedFile,
  type Inputs,
  protectedInputs,
  type TooMany,
} from './milestone-inputs.ts';
import { TOOLCHAIN } from './milestone-references.ts';

/** The most files one scan reads: more makes the inputs unavailable (the verdict `large`). */
export { MAX_FILES } from './milestone-inputs.ts';

/**
 * R2's exact file classes, relative to the product root. Everything not named below, including
 * unknown paths, is review-protected. So are the workspace manifests, lockfiles and tsconfigs, and
 * the bundler, transpiler and CSS configurations (milestone-references.ts), in a folder above the
 * product: a toolchain loads a configuration from a parent folder too.
 */
export type SourceClass =
  | 'snapshots'
  | 'versions'
  | 'scope'
  | 'authority'
  | 'implementation'
  | 'protected'
  | 'outside';

const ANCESTOR =
  /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|tsconfig[^/]*\.json)$/;
const IMPLEMENTATION =
  /^(apps\/api\/|src\/|docs\/)|(^|\/)tests?\/|(^|\/)[^/]*\.test\.[^/]+$|^(README|CHANGELOG)\.md$/;

export function sourceClass(path: string, prefix: string): SourceClass {
  if (!path.startsWith(prefix)) {
    const folder = path.includes('/') ? `${posix.dirname(path)}/` : '';
    const name = posix.basename(path);
    const above = ANCESTOR.test(name) || TOOLCHAIN.test(name);
    return prefix.startsWith(folder) && above ? 'protected' : 'outside';
  }
  const file = path.slice(prefix.length);
  if (file.startsWith('prototype/snapshots/')) return 'snapshots';
  if (file.startsWith('prototype/versions/')) return 'versions';
  if (file === 'plan/roadmap.md' || /^plan\/changes\/[^/]+\.md$/.test(file)) return 'scope';
  if (file === 'plan/approvals.md' || file === 'plan/agents.md') return 'authority';
  return IMPLEMENTATION.test(file) ? 'implementation' : 'protected';
}

export type SourceChange = Readonly<{ path: string; deleted: boolean }>;
const text = (root: string, args: string[]) =>
  milestoneGit(root, args, undefined, 64 * 1024 * 1024).toString('utf8');

/** Repository paths whose mode or bytes differ from `commit`: to `to`, or the live checkout. */
export function sourceChanges(root: string, commit: string, to?: string): SourceChange[] {
  const raw = text(root, [
    'diff',
    '--no-renames',
    '--no-relative',
    '--raw',
    '-z',
    commit,
    ...(to ? [to] : []),
  ])
    .split('\0')
    .filter(Boolean);
  const changes: SourceChange[] = [];
  for (let index = 0; index < raw.length; index += 2) {
    const status = /^:\d+ \d+ \w+ \w+ (\w)/.exec(raw[index] ?? '')?.[1];
    if (!status || raw[index + 1] === undefined) throw new Error('Unreadable source difference');
    changes.push({ path: raw[index + 1] as string, deleted: status === 'D' });
  }
  if (to) return changes;
  const added = text(root, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--full-name',
    '--',
    ':/',
  ]);
  for (const path of added.split('\0').filter(Boolean)) changes.push({ path, deleted: false });
  return changes;
}

export const productPrefix = (root: string) =>
  text(root, ['rev-parse', '--show-prefix']).replace(/\r?\n$/, '');

/** R0 (Record) allows only snapshot files; R1 (sign) also the version history and authority files. */
export function reviewUnchanged(root: string, commit: string, stage: 'record' | 'sign'): boolean {
  const allowed = stage === 'record' ? ['snapshots'] : ['snapshots', 'versions', 'authority'];
  const prefix = productPrefix(root);
  return sourceChanges(root, commit).every((change) =>
    allowed.includes(sourceClass(change.path, prefix)),
  );
}

/** `blocked` names each file the scan cannot follow, relative to the product, and why. */
export type InputVerdict =
  | 'unchanged'
  | 'revision'
  | 'unavailable'
  | 'large'
  | Readonly<{ blocked: readonly BlockedFile[] }>;
/** Input sets by tree, shared by every version of one request. */
export type InputCache = Map<string, Inputs | Blocked | TooMany | undefined>;

/**
 * R2 after a completed approval: backend, test and docs edits keep it, unless a protected file
 * reaches them by a local import in the frozen source or in the tree compared (`to`, or the live
 * checkout), so a deleted or newly shadowing helper is noticed too. Reaching beyond the product
 * (a relative import, a workspace package linked into the repository, or an installed package the
 * approved commit's lockfile does not name as a registry install) makes every edit count,
 * the product's own too: the scan does not read through what it reaches there. A file the scan
 * cannot follow is named; any other failure is `unavailable`.
 */
export function inputsUnchanged(
  root: string,
  commit: string,
  to?: string,
  cache: InputCache = new Map(),
): InputVerdict {
  try {
    const prefix = productPrefix(root);
    const exempt: SourceChange[] = [];
    for (const change of sourceChanges(root, commit, to)) {
      const kind = sourceClass(change.path, prefix);
      if (kind === 'protected') return 'revision';
      if (kind === 'implementation' || kind === 'outside') exempt.push(change);
    }
    if (!exempt.length) return 'unchanged';
    const top = realpathSync.native(
      join(root, ...prefix.split('/').flatMap((part) => (part ? ['..'] : []))),
    );
    if (exempt.some((change) => linked(top, change, to !== undefined))) return 'revision';
    const role = (path: string) => {
      const kind = sourceClass(path, prefix);
      return kind === 'protected' ? 'root' : kind === 'outside' ? 'beyond' : 'other';
    };
    for (const tree of [commit, to]) {
      const key = `${root}\0${commit}\0${tree ?? ''}`;
      if (!cache.has(key)) cache.set(key, protectedInputs(root, top, tree, role, prefix, commit));
      const inputs = cache.get(key);
      if (!inputs) return 'unavailable';
      if ('tooMany' in inputs) return 'large';
      if ('blocked' in inputs) {
        const local = (file: string) =>
          file.startsWith(prefix) ? file.slice(prefix.length) : file;
        return { blocked: inputs.blocked.map(({ file, why }) => ({ file: local(file), why })) };
      }
      if (inputs.beyond || exempt.some((change) => inputs.files.has(change.path)))
        return 'revision';
    }
    return 'unchanged';
  } catch {
    return 'unavailable';
  }
}

/**
 * A changed file with another hard link: an edit in place reaches that other path too (an
 * installed package's file, say), outside what git shows. The live checkout's file is read; a
 * commit compared (`committed`) has no file, so its path in the checkout is read where it exists.
 */
function linked(top: string, change: SourceChange, committed: boolean): boolean {
  if (change.deleted && !committed) return false;
  try {
    return lstatSync(join(top, change.path)).nlink > 1;
  } catch {
    return !committed;
  }
}
