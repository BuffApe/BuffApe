import { realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { MAIN_REF } from '../main-ref.ts';
import { snapshotsDir } from '../prototype/report.ts';
import type { ReviewProof } from '../prototype/review-snapshot.ts';
import { recoverSnapshots } from '../prototype/snapshot-storage.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { authorityGit } from './authority-git.ts';
import { checkoutAt } from './command-environment.ts';

export type PrototypeSource = Omit<ReviewProof, 'fingerprint'> & { dirty: boolean };
const worktrees = ['worktree', 'list', '--porcelain', '-z'];
const topLevel = ['rev-parse', '--show-toplevel'];
const head = ['rev-parse', '--verify', 'HEAD'];
const prefix = ['rev-parse', '--show-prefix'];
const status = (path: string) => [
  'status',
  '--porcelain=v1',
  '--untracked-files=all',
  '--',
  ':/',
  `:(top,exclude)${path}prototype/snapshots`,
];

function selectedCheckout(root: string, change: string, top: string, list: string) {
  const ref = `refs/heads/change/${change}`;
  const branches = list
    .split('\0')
    .filter((field) => field === `branch ${ref}` || field.startsWith(`branch ${ref}-`));
  if (branches.length > 1) throw new Error('Ambiguous checkout');
  const branch = branches[0]?.slice(7);
  const checkout = checkoutAt(root, top, list, branch ?? MAIN_REF);
  if (!branch) return { checkout, place: undefined };
  let coding = false;
  try {
    const inside = relative(
      realpathSync.native(join(checkoutAt(root, top, list), '.ape', 'worktrees')),
      checkout,
    );
    coding = !!inside && !isAbsolute(inside) && inside.split(sep)[0] !== '..';
  } catch {
    // A user's linked checkout need not be part of the studio's coding worktrees.
  }
  return {
    checkout,
    place: { path: checkout, here: checkout === realpathSync.native(root), coding },
  };
}

const git = (root: string, args: string[]) => authorityGit(root, args).trim();
const readGit = async (root: string, args: string[]) =>
  (await hostGit(root, args, { timeout: 10_000, env: localGitEnv })).trim();

export function linkedCheckout(root: string, change: string) {
  return selectedCheckout(root, change, git(root, topLevel), git(root, worktrees)).place;
}

/** Writes and proof checks resolve the selected source at the point of use. */
export function snapshotCheckout(root: string, change: string) {
  const { checkout, place } = selectedCheckout(
    root,
    change,
    git(root, topLevel),
    git(root, worktrees),
  );
  recoverSnapshots(snapshotsDir(checkout));
  const path = git(checkout, prefix);
  const source = {
    change,
    checkout,
    commit: git(checkout, head),
    dirty: !!git(checkout, status(path)),
  };
  return { source, place };
}

/**
 * A status poll must not block other requests while Git finds and scans the checkout. Overlapping
 * polls can see the checkout move, so HEAD is read again after the status. If it is not the commit
 * first read, the read starts over once; if it moves again, the source is unknown (the caller says
 * so). A checkout that moves away and back during the status is not seen, so a record checks the
 * source again before it counts.
 */
export async function readSnapshotCheckout(root: string, change: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    // A porcelain list ends in NUL, so trimming trailing whitespace does not change its fields.
    const [top, list] = await Promise.all([readGit(root, topLevel), readGit(root, worktrees)]);
    const { checkout, place } = selectedCheckout(root, change, top, list);
    recoverSnapshots(snapshotsDir(checkout));
    const [commit, path] = await Promise.all([readGit(checkout, head), readGit(checkout, prefix)]);
    const dirty = !!(await readGit(checkout, status(path)));
    if ((await readGit(checkout, head)) === commit)
      return { source: { change, checkout, commit, dirty }, place };
  }
  throw new Error('The checkout kept changing');
}
