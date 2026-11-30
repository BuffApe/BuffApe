import { MAIN_REF, mainCommit } from '../main-ref.ts';
import { changeTrailers } from '../parse-change-trailers.ts';
import { HOST_GIT_MAX_BUFFER, hostGit, hostGitBytes, localGitEnv } from '../safe-git.ts';
import { t } from './messages.ts';

const bounds = { maxBuffer: HOST_GIT_MAX_BUFFER, timeout: 10_000, env: localGitEnv };
const git = (root: string, args: string[]) =>
  hostGit(root, args, bounds).catch((cause: unknown) => {
    throw new Error(t('prototype.dataHistory'), { cause });
  });
export const dataGitBytes = (root: string, args: string[]) => hostGitBytes(root, args, bounds);
const dataPath = ['--', './prototype/data/'];
const dataFolder = 'prototype/data/';

const changedFiles = async (root: string, before: string, after: string) =>
  (
    await git(root, [
      'diff',
      '--name-only',
      '--no-renames',
      '--no-ext-diff',
      '--ignore-submodules=none',
      '--relative',
      '-z',
      before,
      after,
      ...dataPath,
    ])
  )
    .split('\0')
    .filter(Boolean);

async function mergeBase(root: string, left: string, right: string) {
  const base = (await git(root, ['merge-base', '--all', left, right])).trim();
  if (!base || base.includes('\n')) throw new Error(t('prototype.dataHistory'));
  return base;
}

async function changeTip(root: string, change: string) {
  const ref = `refs/heads/change/${change}`;
  const refs = await git(root, [
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    ref,
    `${ref}-*`,
  ]);
  const matches = refs
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(' '))
    .filter(
      ([name]) =>
        name === ref || (name?.startsWith(`${ref}-`) && !name.slice(ref.length).includes('/')),
    );
  const [name, tip] = matches[0] ?? [];
  if (matches.length !== 1 || !name || !tip) throw new Error(t('prototype.dataHistory'));
  return { ref: name, tip };
}

// Sample files (sorted) that this change's own commits touched after its approval. A commit is
// own when it is on this checkout's history and not on main, even if main made the same edit; a
// merge counts only for what its resolution added beyond what Git merges by itself.
async function ownChanges(root: string, head: string, main: string, approved: string) {
  // Git reads an octopus merge's resolution with a warning instead of a diff: its edits are unknown.
  const octopus = await git(root, [
    'rev-list',
    '--min-parents=3',
    '-1',
    head,
    `^${main}`,
    `^${approved}`,
  ]);
  if (octopus.trim()) throw new Error(t('prototype.dataHistory'));
  const log = await git(root, [
    'log',
    '--full-history',
    '--remerge-diff',
    '--no-renames',
    '--no-ext-diff',
    '--ignore-submodules=none',
    '--no-notes',
    '--no-decorate',
    '--no-show-signature',
    '--relative',
    '--name-only',
    '-z',
    '--format=%x01',
    head,
    `^${main}`,
    `^${approved}`,
    ...dataPath,
  ]);
  // Git puts a newline between a merge's header and its names.
  const names = log
    .replaceAll('\u0001', '\0')
    .split('\0')
    .map((name) => name.replace(/^\n/, ''));
  // Only paths under the sample folder count; anything else Git printed is not a path.
  return [...new Set(names.filter((name) => name.startsWith(dataFolder)))].sort();
}

// The model reads the sample folder from disk, so every file there must be what Git committed:
// no edits or untracked files, no ignored files, and no tracked file Git is told not to look at.
async function sampleFolderIsClean(root: string) {
  const status = await git(root, [
    'status',
    '--porcelain=v1',
    '--untracked-files=all',
    '--ignored',
    ...dataPath,
  ]);
  if (status) throw new Error(t('prototype.dataUncommitted'));
  const listed = await git(root, ['ls-files', '-v', '-z', ...dataPath]);
  // Lowercase marks assume-unchanged and S marks skip-worktree.
  if (listed.split('\0').some((entry) => /^[a-zS] /.test(entry)))
    throw new Error(t('prototype.dataUncommitted'));
}

export async function dataFileChanges(root: string, approved: string, change: string) {
  const shallow = await git(root, ['rev-parse', '--is-shallow-repository']);
  if (shallow.trim() !== 'false') throw new Error(t('prototype.dataHistory'));
  const main = await mainCommit(root, git);
  const { ref, tip } = await changeTip(root, change);
  const checkout = await git(root, ['rev-list', '--parents', '-1', 'HEAD']);
  const [head, ...parents] = checkout.trim().split(' ');
  // Own commits are named by the change's own branch: HEAD must be attached to it, or be the merge
  // command's candidate commit (which joins main and the change tip). Main's checkout at the tip
  // has no own commits at all.
  const branch = (await git(root, ['rev-parse', '--symbolic-full-name', 'HEAD'])).trim();
  const candidate = parents.includes(main) && parents.includes(tip);
  const onChange = head === tip && (branch === ref || (head === main && branch === MAIN_REF));
  if (!head || !(candidate || onChange)) throw new Error(t('prototype.dataHistory'));
  await sampleFolderIsClean(root);

  const shared = await mergeBase(root, main, head);
  const approvedShared = await mergeBase(root, approved, shared);
  const ownFiles = await ownChanges(root, head, main, approved);
  const own = new Set(ownFiles);
  const sharedFiles = await changedFiles(root, approvedShared, shared);
  return { ownFiles, mainFiles: sharedFiles.filter((file) => !own.has(file)), shared };
}

/** Change IDs for the existing JSON model report. File attribution uses the own commits and trees above. */
export async function sharedDataAuthors(
  root: string,
  approved: string,
  shared: string,
  change: string,
) {
  const separator = '\0commit\0';
  const log = await git(root, [
    'log',
    '--full-history',
    '--reverse',
    '--topo-order',
    '--no-merges',
    '--no-renames',
    '--relative',
    '--no-notes',
    '--no-decorate',
    '--no-show-signature',
    '--name-only',
    '-z',
    '--format=%x00commit%x00%(trailers:key=Change)',
    shared,
    `^${approved}`,
    ...dataPath,
  ]);
  const byFile = new Map<string, Set<string>>();
  const unnamed = new Set<string>();
  for (const row of log.split(separator).slice(1)) {
    const [trailers = '', ...files] = row.split('\0');
    const ids = changeTrailers(trailers).filter((id) => id !== change);
    // Git separates the commit header from the names with a newline.
    if (files[0]?.startsWith('\n')) files[0] = files[0].slice(1);
    for (const file of files.filter(Boolean)) {
      // One commit that names no other change leaves the file unattributed.
      if (!ids.length) unnamed.add(file);
      const by = byFile.get(file) ?? new Set<string>();
      for (const id of ids) by.add(id);
      byFile.set(file, by);
    }
  }
  for (const file of unnamed) byFile.delete(file);
  return byFile;
}
