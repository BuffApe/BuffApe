import { existsSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import { GitBusy } from '../git-safety.ts';
import { diagnosticDetail } from './chat/detail.ts';
import type { Git } from './save-git.ts';
import { names, t } from './save-messages.ts';

export function failure(error: unknown) {
  // Held while an agent's turn changed git's settings: nothing ran, the check restores them.
  if (error instanceof GitBusy) return { ok: false, detail: t('ui.save.gitBusy') };
  if ((error as NodeJS.ErrnoException).code === 'ETIMEDOUT')
    return { ok: false, detail: t('ui.save.timeout') };
  const output = error as { stdout?: string; stderr?: string };
  const tail = stripVTControlCharacters(`${output.stdout ?? ''}\n${output.stderr ?? ''}`)
    .replace(/[^\S\r\n]+$/gm, '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, (char) => (char === '\n' ? char : ''))
    .trim()
    .split('\n')
    .slice(-10)
    .join('\n');
  return {
    ok: false,
    detail: [
      t('ui.save.held'),
      /['"]hook['"] is not a git command/i.test(tail) ? t('ui.save.gitVersion') : '',
      diagnosticDetail(tail),
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/**
 * The tree Git's commit steps would commit against the tree the person reviewed: a hook
 * (pre-commit, for one) that changed it is never saved. Undefined when the trees match.
 */
export async function changedByChecks(
  git: Git,
  tree: string,
  reviewed: string,
  files: string[],
  fingerprint: string,
) {
  if (tree === reviewed) return undefined;
  const differing = (
    await git(['diff-tree', '-r', '--name-only', '--no-renames', '-z', reviewed, tree])
  )
    .split('\0')
    .filter(Boolean)
    .sort();
  return {
    ok: false,
    changed: differing,
    preview: files,
    fingerprint,
    detail: t('ui.save.checksChanged', { files: names(differing) }),
  };
}

/** A refused ref transaction is different from a competing writer or an outstanding lock. */
export async function refFailure(
  git: Git,
  head: string,
  error: unknown,
  files: string[],
  fingerprint: string,
) {
  const current = (
    await git(['rev-parse', '--verify', 'refs/heads/main']).catch(() => undefined)
  )?.trim();
  if (current === head) {
    const lock = (
      await git([
        'rev-parse',
        '--path-format=absolute',
        '--git-path',
        'refs/heads/main.lock',
      ]).catch(() => '')
    ).replace(/\r?\n$/, '');
    if (!existsSync(lock)) return held(error, files, fingerprint);
  }
  return { ok: false, detail: t('ui.save.mainMoved'), preview: files, fingerprint };
}

/**
 * What the save expects on HEAD once it committed: one commit on top of `head`, the HEAD it started
 * from (no parent when `head` is ''). A hook that committed on top of the save's commit or moved
 * HEAD (an undo, a rebase) leaves a HEAD the save cannot explain; so does one it cannot read.
 */
export const onHead = async (git: Git, head: string, commit: string) =>
  (await git(['rev-parse', `${commit}^@`]).catch(() => undefined))?.split('\n')[0]?.trim() === head;

/** The save cannot tell what HEAD holds: it moves nothing and names the step to finish. */
export const unknown = (files: string[]) => ({
  ok: false,
  detail: t('ui.save.commitUnknown', { files: names(files) }),
});

/** A hook or Git step refused before main moved: nothing was committed. */
export function held(error: unknown, files: string[], fingerprint: string) {
  const failed = failure(error);
  const detail =
    (error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
      ? `${t('ui.save.held')}\n${failed.detail}`
      : failed.detail;
  return {
    ...failed,
    detail,
    preview: files,
    fingerprint,
    refused: { file: files.find((file) => detail.includes(file)), reason: detail },
  };
}
