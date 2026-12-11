import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MAIN_REF } from '../main-ref.ts';
import { COMP_FILE, COMP_SUBJECT } from '../prototype/comp-record.ts';
import { toldMainMove } from './chat/acp-hold.ts';
import type { SaveBody } from './save-body.ts';
import { changedByChecks, held, onHead, refFailure, unknown } from './save-failure.ts';
import type { Git } from './save-git.ts';
import { editedHooks } from './save-hooks.ts';
import { t } from './save-messages.ts';

const stepNames: Partial<Record<SaveBody['step'], string>> = {
  brief: 'brief',
  plan: 'plan',
  journeys: 'journeys',
  structure: 'structure',
  brand: 'brand',
  prototype: 'prototype',
  build: 'build',
  release: 'release',
};
export interface ApprovalMessage {
  file: string;
  record: string;
}

export function stepMessage(step: SaveBody['step'], count: number, approval?: ApprovalMessage) {
  if (step === 'places-approval') return 'plan: approve the places';
  if (step === 'prototype-approval' && approval?.file === COMP_FILE) return COMP_SUBJECT;
  if (step === 'prototype-approval' && approval) {
    const change = /^prototype\/versions\/(C-\d{3,})\.json$/.exec(approval.file)?.[1];
    try {
      // A signature for a newer version that waits for more names that version, as partial.
      const record = JSON.parse(approval.record);
      const version = (record?.pending ?? record?.approved)?.version;
      if (change && Number.isSafeInteger(version) && version > 0)
        return `prototype: approve ${change} v${version}${record?.pending ? ' (partial)' : ''}`;
    } catch {
      // An unreadable record keeps the existing subject.
    }
  }
  const name = stepNames[step];
  return name
    ? `${name}: saved from the studio (${new Intl.NumberFormat('en').format(count)} ${count === 1 ? 'file' : 'files'})`
    : `${step}: saved from the studio`;
}

interface Staged {
  index: string;
  tree: string;
  fingerprint: string;
}

async function prepareCommit(
  git: Git,
  folder: string,
  staged: Staged,
  files: string[],
  message: string,
  trailers: string,
) {
  const file = join(dirname(folder), 'COMMIT_EDITMSG');
  // Hooks run at the repository top level; pass the message path as git commit does.
  const top = (await git(['rev-parse', '--show-toplevel'])).trim();
  const hookFile = (await git(['-C', top, 'rev-parse', '--git-path', 'COMMIT_EDITMSG'])).replace(
    /\r?\n$/,
    '',
  );
  const [signing] = await Promise.all([
    git(['config', '--type=bool', '--default=false', 'commit.gpgSign']),
    git(['update-index', '-q', '--refresh'], staged.index),
  ]);
  await git(['hook', 'run', '--ignore-missing', 'pre-commit'], staged.index);
  const tree = (await git(['write-tree'], staged.index)).trim();
  const changed = await changedByChecks(git, tree, staged.tree, files, staged.fingerprint);
  if (changed) return changed;
  await writeFile(file, `${message}\n`);
  await git(['hook', 'run', '--ignore-missing', 'commit-msg', '--', hookFile], staged.index);
  if (trailers) {
    const afterMessage = (await git(['write-tree'], staged.index)).trim();
    const changed = await changedByChecks(
      git,
      afterMessage,
      staged.tree,
      files,
      staged.fingerprint,
    );
    if (changed) return changed;
  }
  const clean = await git(['stripspace'], undefined, await readFile(file, 'utf8'));
  if (!clean) return held(new Error('Empty commit message'), files, staged.fingerprint);
  if (trailers && !clean.trimEnd().endsWith(trailers))
    return { ok: false, detail: t('ui.save.exact') };
  await writeFile(file, clean);
  return { tree, file, sign: signing.trim() === 'true' ? ['-S'] : [] };
}

/**
 * `git commit -m`'s steps in the product's own repository (its gitdir, branch, config and hooks) on
 * the save's index, except that main moves only to the reviewed tree, from the expected head.
 * `folder` is the save's folder inside the gitdir.
 */
export async function publish(
  git: Git,
  folder: string,
  head: string,
  staged: Staged,
  files: string[],
  message: string,
  follow?: (commit: string) => Promise<unknown>,
  {
    ref = MAIN_REF,
    beforePublish,
    allowed,
    trailers = '',
  }: {
    ref?: string;
    beforePublish?: () => Promise<string | undefined>;
    allowed?: () => boolean;
    trailers?: string;
  } = {},
) {
  let commit: string;
  try {
    // No hook runs while the hooks folder holds a change, a new or an ignored file.
    const edited = await editedHooks(git, files, staged.fingerprint);
    if (edited) return edited;
    const prepared = await prepareCommit(git, folder, staged, files, message, trailers);
    if (!('tree' in prepared)) return prepared;
    const { tree, file, sign } = prepared;
    if (!tree || !file || !sign) return { ok: false, detail: t('ui.save.exact') };
    const parent = head ? ['-p', head] : [];
    commit = (await git(['commit-tree', tree, ...parent, ...sign, '-F', file])).trim();
    const refusal = await beforePublish?.();
    if (refusal) return { ok: false, detail: refusal };
  } catch (error) {
    return held(error, files, staged.fingerprint);
  }
  try {
    const expected = head || '0'.repeat(commit.length);
    // Stop or a level change can land while the last Git guard is awaiting its result.
    if (allowed && !allowed()) return { ok: false, detail: t('ui.save.exact') };
    const update = () =>
      git([
        'update-ref',
        ...(beforePublish ? ['--no-deref'] : []),
        '-m',
        `commit: ${message.split('\n')[0]}`,
        ref,
        commit,
        expected,
      ]);
    // An open ACP turn's check hears of main's move first (acp-hold.ts).
    const common = () => git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
    await (ref === MAIN_REF ? toldMainMove(common, [ref, head, commit], update) : update());
  } catch (error) {
    // An error or a timeout can come after the update: main itself says whether it holds the commit.
    const holds = await git(['merge-base', '--is-ancestor', commit, ref]).then(
      () => true,
      (error: { code?: unknown }) => (error.code === 1 ? false : undefined),
    );
    if (holds === undefined) return unknown(files);
    if (!holds)
      return beforePublish
        ? held(error, files, staged.fingerprint)
        : refFailure(git, head, error, files, staged.fingerprint);
  }
  // Follow the committed tree before slow post-commit checks can expose ghost deletions.
  await follow?.(commit);
  // Git ignores post-commit's exit status, and so does the save: main already holds the commit.
  await git(['hook', 'run', '--ignore-missing', 'post-commit'], staged.index).catch(() => {});
  // HEAD is the save's commit, or one a post-commit hook amended on the same head and tree.
  const final = (await git(['rev-parse', '--verify', 'HEAD']).catch(() => '')).trim();
  if (final === commit) return { ok: true, commit };
  const amended = final && (await git(['rev-parse', `${final}^{tree}`]).catch(() => '')).trim();
  const finalMessage =
    amended === staged.tree && trailers
      ? await git(['show', '-s', '--format=%B', final]).catch(() => '')
      : '';
  if (
    amended === staged.tree &&
    (!trailers || finalMessage.trimEnd().endsWith(trailers)) &&
    (await onHead(git, head, final))
  )
    return { ok: true, commit: final };
  return unknown(files);
}
