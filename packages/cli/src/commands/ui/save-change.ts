import { realpathSync } from 'node:fs';
import { join, posix, relative, resolve } from 'node:path';
import { context } from '../change-merge.ts';
import { same, unsavedPaths } from '../change-merge-clean.ts';
import { mainCommit } from '../main-ref.ts';
import { literalAgentPaths } from './autopilot-protection.ts';
import { ChatStore } from './chat/store.ts';
import { workingTree, writesInChange } from './chat/worktree.ts';
import { type Git, gitFor } from './save-git.ts';
import { savePathReason } from './save-paths.ts';
import { protectedSaveFiles } from './save-protection.ts';

const readGit = (cwd: string, args: string[]) =>
  gitFor(cwd)(args, undefined, undefined, args[0] === 'status' ? 64 * 1024 * 1024 : undefined);
const line = (value: string) => value.replace(/\r?\n$/, '');
const commonDir = async (cwd: string) =>
  realpathSync.native(
    line(await readGit(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])),
  );

export function hasChangeSaveNotice(root: string, change: string) {
  return new ChatStore(root)
    .all()
    .some(
      (chat) =>
        chat.change === change &&
        writesInChange(chat) &&
        chat.messages.findLast((message) => message.end)?.end?.unsaved,
    );
}

export function clearChangeSaveNotices(root: string, change: string) {
  const store = new ChatStore(root);
  for (const chat of store.all()) {
    if (chat.change !== change || !writesInChange(chat) || chat.state === 'running') continue;
    const end = chat.messages.findLast((message) => message.end)?.end;
    if (!end?.unsaved) continue;
    delete end.unsaved;
    store.saveRetry(chat);
  }
}

/** Read the checkout Studio opened for this change. Refuse a link even when it stays in the repo. */
export async function changeCheckout(root: string, change: string) {
  if (!/^C-\d{3,}$/.test(change)) throw new Error();
  const tree = workingTree(root, { change, work: 'coding' });
  const rootReal = realpathSync.native(root);
  const expected = join(rootReal, '.ape', 'worktrees', change);
  if (!same(realpathSync.native(tree), expected)) throw new Error();
  const checkout = line(await readGit(tree, ['rev-parse', '--show-toplevel']));
  if (
    !same(realpathSync.native(checkout), expected) ||
    !same(await commonDir(tree), await commonDir(root))
  )
    throw new Error();
  const top = line(await readGit(root, ['rev-parse', '--show-toplevel']));
  const offset = relative(realpathSync.native(top), rootReal).replaceAll('\\', '/');
  return { tree, offset };
}

export async function changeSavePaths(root: string, change: string) {
  const { tree, offset } = await changeCheckout(root, change);
  const paths = (await unsavedPaths(tree, offset, readGit)).sort();
  return { tree, offset, paths };
}

type ChangePaths = Awaited<ReturnType<typeof changeSavePaths>>;

/** Match the registered checkout and exact branch before opening the save index. */
export async function changeSaveRef(
  root: string,
  change: string,
  { tree }: Pick<ChangePaths, 'tree'>,
) {
  const { tree: checkout } = await context(root, change, async (cwd, args) =>
    line(await readGit(cwd, args)),
  );
  if (resolve(checkout.path) !== tree) return;
  return `refs/heads/${checkout.branch}`;
}

export async function cleanChangeTip(root: string, change: string, found: ChangePaths) {
  let tip: string | undefined;
  try {
    const ref = await changeSaveRef(root, change, found);
    if (!ref) return {};
    tip = (await readGit(found.tree, ['show-ref', '--verify', '--hash', ref])).trim();
    const main = await mainCommit(root, readGit);
    await readGit(found.tree, ['merge-base', '--is-ancestor', tip, main]);
    return { tip, integrated: true };
  } catch {
    return { tip };
  }
}

async function indexConflicts(git: Git, head: string, files: string[]) {
  const [base, index] = await Promise.all([
    git(['ls-tree', '-r', '-z', '--full-tree', head]),
    git(['ls-files', '--stage', '--full-name', '-z']),
  ]);
  const paths = new Set(files);
  return (
    index.split('\0').some((entry) => / [123]$/.test(entry.split('\t', 1)[0] ?? '')) ||
    `${base}${index}`
      .split('\0')
      .some(
        (entry) =>
          /^(?:120000|160000) /.test(entry) && paths.has(entry.slice(entry.indexOf('\t') + 1)),
      )
  );
}

/** All paths pass together. Refuse Git links and symlinks even when their files look ordinary. */
export async function changePathsAllowed(
  root: string,
  git: Git,
  head: string,
  { tree, offset, paths: files }: ChangePaths,
) {
  if (offset && savePathReason(tree, [offset])) return false;
  const main = await mainCommit(root, readGit);
  const source = await readGit(root, ['show', `${main}:./buffcore.config.ts`]);
  const hidden = literalAgentPaths(source, 'hidden', [])?.map((pattern) => pattern.toLowerCase());
  if (!hidden || savePathReason(tree, files, hidden)) return false;
  if (await indexConflicts(git, head, files)) return false;
  const config = posix.join(offset, 'buffcore.config.ts');
  if ((await protectedSaveFiles(git, head, files, config)).length) return false;
  if (main !== head && (await protectedSaveFiles(git, main, files, config)).length) return false;
  if (files.some((file) => /(?:^|\/)plan\/places\.json$/i.test(file))) return false;
  // Git normally permits an already tracked path even if an ignore rule now matches it.
  return git(
    ['check-ignore', '--no-index', '--stdin', '-z'],
    undefined,
    `${files.join('\0')}\0`,
  ).then(
    () => false,
    (error: { code?: number }) => error.code === 1,
  );
}
