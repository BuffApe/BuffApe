// `ape agents held [base]`: the protected paths and coverage floors a person approves at merge.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { MAIN_REF, mainCommitSync } from '../main-ref.ts';
import { matches } from './patterns.ts';

const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const git = (repo: string, ...args: string[]) =>
  spawnSync('git', ['--no-replace-objects', ...args], { cwd: repo, encoding: 'utf8' });

function mergeHeads(repo: string): string[] {
  // Git exports one GITHEAD_<oid> per incoming head before it runs pre-merge-commit.
  // MERGE_HEAD is written when Git stops before committing (e.g. with --no-commit).
  const incoming = Object.keys(process.env)
    .filter((name) => name.startsWith('GITHEAD_'))
    .map((name) => name.slice('GITHEAD_'.length))
    .filter((oid) => OID.test(oid));
  if (incoming.length) return incoming;
  const file = git(repo, 'rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD');
  if (file.status === 0) {
    try {
      const heads = readFileSync(file.stdout.trimEnd(), 'utf8').trim().split(/\s+/);
      if (heads.every((oid) => OID.test(oid))) return heads;
    } catch {
      // Git may have no pending merge in this worktree.
    }
  }
  throw new Error('Cannot check the merge: Git did not provide its incoming heads.');
}

export function protectedMain(repo: string): string {
  return mainCommitSync((args) => {
    const result = git(repo, ...args);
    if (result.status !== 0)
      throw new Error(`Cannot check the merge: could not resolve main (${MAIN_REF}).`);
    return result.stdout;
  });
}

function localMain(repo: string): string | undefined {
  try {
    return protectedMain(repo);
  } catch {
    return undefined;
  }
}

/** Use main's committed tip only when the merge brings it in. */
export function mergeComparison(repo: string) {
  const current = git(repo, 'rev-parse', '--verify', 'HEAD^{commit}');
  if (current.status !== 0) throw new Error('Cannot check the merge: could not resolve HEAD.');
  const head = current.stdout.trim();
  const incoming = mergeHeads(repo);
  if (git(repo, 'merge-base', '--octopus', head, ...incoming).status !== 0)
    throw new Error('Cannot check the merge: the merge parents have no common history.');
  const main = localMain(repo);
  // A symbolic main would let a write to some other branch move the trusted tip.
  if (
    main &&
    incoming.includes(main) &&
    git(repo, 'symbolic-ref', '--quiet', '--no-recurse', MAIN_REF).status === 1
  )
    return { head, compareTo: main };
  return { head, compareTo: head };
}

/**
 * Paths relative to the repository root. List both endpoints of a rename so either can be held.
 */
export function changedPaths(repo: string, range: string[], paths: string[] = []): string[] {
  const result = git(
    repo,
    'diff',
    '--name-only',
    '-z',
    '--no-renames',
    '--no-relative',
    '--ignore-submodules=none',
    ...range,
    '--',
    ...paths,
  );
  if (result.status !== 0)
    throw new Error(`git diff ${range.join(' ')} failed: ${result.stderr?.trim() ?? result.error}`);
  return result.stdout.split('\0').filter(Boolean);
}

/** The changed paths a person approves. */
export const heldPaths = (protectedPatterns: readonly string[], changed: readonly string[]) =>
  changed.filter((path) =>
    protectedPatterns.some((p) => matches(p.toLowerCase(), path.toLowerCase())),
  );

/** What `held` says: nothing to hold, or the paths and floors and how a person approves them. */
export function heldReport(held: readonly string[], lowered: readonly string[] = []): string {
  if (!held.length && !lowered.length)
    return 'No protected path changed and no coverage floor fell: nothing to hold.';
  const list = (title: string, lines: readonly string[]) =>
    lines.length ? [title, ...lines.map((line) => `  ${line}`)] : [];
  return [
    'Held for a person:',
    ...list("This change touches protected paths (buffcore.config.ts's agents list):", held),
    ...list('This change lowers coverage floors:', lowered),
    'A person approves it at merge: they merge it themselves, or tell the agent to merge with --no-verify.',
  ].join('\n');
}
