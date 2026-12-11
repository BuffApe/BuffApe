import { mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Viewer } from '@buffcore/contracts/workbench';
import { ApprovalRefusal } from '../approval-rules.ts';
import { t } from '../extension/places-messages.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { noteStudioWrite } from './chat/acp-hold.ts';
import { authorizeSave, contentHash, type SaveSource } from './host-save.ts';
import { placesFile } from './places-change.ts';
import { operationInProgress } from './save-change-step.ts';
import { type Git, identityEnv } from './save-git.ts';
import { withSaveIndex } from './save-index-lock.ts';
import { savePathReason } from './save-paths.ts';

const line = (text: string) => text.replace(/\r?\n$/, '');
const readGit = (root: string, args: string[]) =>
  hostGit(root, args, { env: localGitEnv, timeout: 10_000 });

async function checkRecord(path: string, git: Git, before?: string) {
  const unsafe = savePathReason(path, [placesFile]);
  if (unsafe) throw new ApprovalRefusal(unsafe);
  const working = await readFile(join(path, placesFile), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    },
  );
  const normalized = (value?: string) => value?.replaceAll('\r\n', '\n');
  if (
    normalized(working) !== normalized(before) ||
    (await git(['status', '--porcelain=v1', '--untracked-files=all', '--', placesFile])).trim()
  )
    throw new ApprovalRefusal(t('places.uncommitted'));
}

/** Hold HEAD while using a named ref from the studio's other checkout. */
async function withHeadLock<T>(dir: string, action: () => Promise<T>) {
  const path = join(dir, 'HEAD.lock');
  const handle = await open(path, 'wx');
  try {
    return await action();
  } finally {
    await handle.close();
    await rm(path, { force: true });
  }
}

/**
 * Prepare the exact JSON blob off the working checkout. Both its index and HEAD stay
 * locked from the final checks through updating the named ref and refreshing the one file.
 */
export async function saveChangePlaces({
  root,
  target,
  change,
  before,
  text,
  signer,
  viewer,
  source,
  assertCurrent,
}: {
  root: string;
  target: { ref: string; head: string; path: string };
  change: string;
  before?: string;
  text: string;
  signer: string;
  viewer: Viewer;
  source: SaveSource;
  assertCurrent: () => Promise<void>;
}) {
  const { path, head, ref } = target;
  const [top, prefix, dir, name] = await Promise.all([
    readGit(path, ['rev-parse', '--show-toplevel']).then(line),
    readGit(path, ['rev-parse', '--show-prefix']).then(line),
    readGit(path, ['rev-parse', '--absolute-git-dir']).then(line),
    source.hosted
      ? viewer.name
      : readGit(root, ['config', '--get', 'user.name']).then(
          (value) => value.trim(),
          () => signer,
        ),
  ]);
  const identity = identityEnv({ name: name || signer, email: signer });
  const gitAt =
    (cwd: string): Git =>
    (args, index, input, maxBuffer) =>
      hostGit(cwd, args, {
        env: { ...localGitEnv, ...identity, ...(index ? { GIT_INDEX_FILE: index } : {}) },
        input,
        maxBuffer,
        timeout: 10_000,
      });
  const git = gitAt(top);
  const product = gitAt(path);
  await checkRecord(path, product, before);
  if (before === text) return;
  const allowed = await authorizeSave(
    path,
    product,
    'places-approval',
    head,
    [placesFile],
    source,
    async () => [contentHash(text)],
  );
  const folder = await mkdtemp(join(dir, 'studio-places-'));
  let published = false;
  try {
    const index = join(folder, 'approval-index');
    const blob = line(await git(['hash-object', '-w', '--stdin', '--no-filters'], undefined, text));
    const add = ['update-index', '--add', '--cacheinfo', '100644', blob, `${prefix}${placesFile}`];
    await git(['read-tree', head], index);
    await git(add, index);
    const tree = line(await git(['write-tree'], index));
    const commit = line(
      await git(
        ['commit-tree', tree, '-p', head],
        undefined,
        `plan: approve the places\n\nChange: ${change}\nTask: approve places\n`,
      ),
    );
    const prepared = join(folder, 'places.json');
    await writeFile(prepared, text);
    await withHeadLock(dir, () =>
      withSaveIndex(git, folder, async (realIndex) => {
        await assertCurrent();
        if (operationInProgress(dir)) throw new ApprovalRefusal(t('places.branch'));
        await checkRecord(path, product, before);
        await allowed?.(tree);
        await realIndex(add);
        const file = join(path, placesFile);
        if (source.signal?.aborted) throw new ApprovalRefusal(t('places.stale'));
        const refusal = savePathReason(path, [placesFile]);
        if (refusal) throw new ApprovalRefusal(refusal);
        // The studio checkout is distinct, so this CAS does not need the change checkout's HEAD lock.
        try {
          await readGit(root, [
            'update-ref',
            '--no-deref',
            '-m',
            'commit: plan: approve the places',
            ref,
            commit,
            head,
          ]);
        } catch (error) {
          const holds = await readGit(root, ['merge-base', '--is-ancestor', commit, ref]).then(
            () => true,
            () => false,
          );
          if (!holds) throw error;
        }
        published = true;
        await mkdir(dirname(file), { recursive: true });
        // Rename replaces only this directory entry, including when the old file has a hard link.
        noteStudioWrite(file, text);
        await rename(prepared, file);
        return { updated: true };
      }),
    );
  } catch (error) {
    // Once the ref advanced, the signed record is committed even if refreshing the checkout failed.
    if (!published) throw error;
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}
