import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { parseCommittedAgents } from '../agents-file.ts';
import { branchChange } from '../change-trailers.ts';
import { mainCommit } from '../main-ref.ts';
import { type HostLevel, levelElsewhere } from './host.ts';
import { authorizeSave, type SaveSource, saveRefused, treeHashes } from './host-save.ts';
import { reviewedStep, type SaveBody } from './save-body.ts';
import type { Git } from './save-git.ts';
import { absentRef } from './save-guard.ts';
import { withSaveIndex } from './save-index-lock.ts';
import { names, t } from './save-messages.ts';
import { savePathReason } from './save-paths.ts';
import { type ApprovalMessage, publish, stepMessage } from './save-publish.ts';
import { samePaths, saveTree, selectedIndex, treePaths } from './save-tree.ts';

async function snapshot(
  root: string,
  git: Git,
  step: SaveBody['step'],
  head: string,
  files: string[],
  folder: string,
) {
  const index = join(folder, 'index');
  const paths = join(folder, 'paths');
  const stagedIndex = await selectedIndex(git, files);
  const { base, tree } = await saveTree(root, git, head, files, index);
  const changed = await treePaths(git, base, tree);
  // The step is part of the review: a set previewed for one step never confirms for another.
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ step, head, files, tree, stagedIndex }))
    .digest('hex');
  return { index, paths, base, tree, changed, fingerprint };
}

export interface SaveOptions {
  approval?: ApprovalMessage;
  source?: SaveSource;
  authorized?: (tree: string) => Promise<void>;
  prepare?: (git: Git) => Promise<((tree: string) => Promise<void>) | undefined>;
  /** A host owns the level: a save that changes it is refused before the host is asked. */
  control?: HostLevel;
  /** Looks at main's tree (`base`) and the exact tree this save would commit; throws to refuse. */
  review?: (base: string, tree: string) => Promise<void>;
  /** The person's explicit completion, a Change trailer on an otherwise empty commit. */
  completion?: { change: string; check: () => Promise<string | undefined> };
  target?: {
    ref: string;
    change: string;
    levelFile: string;
    allowed?: () => boolean;
    beforePublish: () => Promise<string | undefined>;
  };
}

async function workingChanged(git: Git, index: string, files: readonly string[]) {
  const diff = await git(['diff', '--name-only', '--no-renames', '--relative', '-z'], index);
  const changed = new Set(diff.split('\0'));
  return files.some((file) => changed.has(file));
}

/**
 * Read the exact saved tree, never a working file that can change after the snapshot. Never ask
 * counts as part of the level: a generic save may change neither.
 */
async function levelAt(git: Git, ref: string, path: string) {
  try {
    const file = parseCommittedAgents(await git(['show', `${ref}:./${path}`]));
    return file.neverAsk === false ? file.level : `${file.level}+neverAsk`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ETIMEDOUT') throw error;
    return undefined;
  }
}

export async function commitFiles(
  root: string,
  git: Git,
  body: SaveBody,
  head: string,
  files: string[],
  guard: () => Promise<string | undefined>,
  { source, authorized, control, approval, review, target, completion }: SaveOptions = {},
) {
  const reason = await savePathReason(root, files);
  if (reason) return { ok: false, detail: reason };
  const folder = await mkdtemp(
    join((await git(['rev-parse', '--absolute-git-dir'])).trim(), 'studio-save-'),
  );
  try {
    const staged = await snapshot(root, git, body.step, head, files, folder);
    await review?.(staged.base, staged.tree);
    const levelFile = target?.levelFile ?? 'plan/agents.md';
    if (control && files.includes(levelFile)) {
      const proposed = await levelAt(git, staged.tree, levelFile);
      const main = await mainCommit(root, (_cwd, args) => git(args)).catch(absentRef);
      // An absent, unreadable or damaged main grants what it does in effect: You drive, with Skip
      // permission prompts off (it needs main's file, agents-file.ts).
      const committed = (main && (await levelAt(git, main, levelFile))) || 'guide';
      if (!proposed || proposed !== committed) {
        const refusal = levelElsewhere(control);
        return { ...refusal, detail: refusal.error };
      }
    }
    if (
      !completion &&
      reviewedStep(body.step) &&
      (!('fingerprint' in body) || body.fingerprint !== staged.fingerprint)
    )
      return {
        ok: false,
        preview: files,
        fingerprint: staged.fingerprint,
        detail: t('ui.save.preview'),
      };
    if (!samePaths(staged.changed, files)) return { ok: false, detail: t('ui.save.exact') };
    const unsafe = await savePathReason(root, files);
    if (unsafe) return { ok: false, detail: unsafe };
    const refusal = await guard();
    const current = (
      await git(['rev-parse', '--verify', 'HEAD']).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ETIMEDOUT') throw error;
        return '';
      })
    ).trim();
    if (refusal || current !== head) return { ok: false, detail: refusal ?? t('ui.save.busy') };
    if (!files.length && !completion) return { ok: true, files: [], detail: t('ui.save.empty') };
    // The host is asked about the staged bytes, the ones Git commits (after core.autocrlf).
    const permission =
      authorized ??
      (await authorizeSave(root, git, body.step, head, files, source, () =>
        treeHashes(root, git, staged.tree, files),
      ));
    if (permission) {
      const current = await snapshot(root, git, body.step, head, files, folder);
      if (current.fingerprint !== staged.fingerprint) throw saveRefused('save_artifact_changed');
    }
    const lastRefusal = await guard();
    if (lastRefusal) return { ok: false, detail: lastRefusal };
    // Every path below is repo-relative; `prefix` is the product's folder in the repository.
    const prefix = (await git(['rev-parse', '--show-prefix'])).trim();
    const before = head || staged.base;
    const follow = (commit: string) => {
      const update = (index: Git) =>
        followIndex(index, prefix, commit, before, staged.paths, files);
      return target
        ? withSaveIndex(git, folder, update).catch(() => ({
            left: files,
            unread: true,
            staged: [],
          }))
        : update(git);
    };
    // Every reply with a commit refreshes the index and names any staging it keeps.
    const settle = async <T extends { ok: boolean; commit?: string; detail: string }>(
      reply: T,
    ): Promise<T> => {
      if (!reply.commit) return reply;
      const { left, unread, staged } = await follow(reply.commit);
      const detail = [
        reply.detail,
        left.length ? t('ui.save.index', { commit: reply.commit, files: names(left) }) : '',
        unread ? t('ui.save.indexUnread') : '',
        staged.length
          ? t('ui.save.staged', {
              files: names(staged.slice(0, 10)),
              count: Math.max(0, staged.length - 10),
            })
          : '',
      ];
      return { ...reply, ok: reply.ok && !left.length, detail: detail.filter(Boolean).join('\n') };
    };
    // The answer allows only this tree: its bytes must be the ones the host was asked about.
    await permission?.(staged.tree);
    const change = completion?.change ?? (target && branchChange(root));
    if (target && change !== target.change) return { ok: false, detail: t('ui.save.exact') };
    const trailers = change
      ? `\n\nChange: ${change}\nTask: ${t('ui.save.task', { step: body.step.replaceAll('-', '_') }, 'en')}`
      : '';
    const subject = completion
      ? `build: mark ${completion.change} built`
      : stepMessage(body.step, files.length, approval);
    const message = `${subject}${trailers}`;
    const published = await publish(
      git,
      folder,
      head,
      staged,
      files,
      message,
      completion ? undefined : follow,
      {
        ...target,
        trailers,
        allowed:
          (target || completion) &&
          (() => !source?.signal?.aborted && (target?.allowed?.() ?? true)),
        beforePublish: completion
          ? async () => (await completion.check()) ?? guard()
          : target &&
            (async () => {
              const refused = await target.beforePublish();
              if (refused) return refused;
              if (await workingChanged(git, staged.index, files))
                return t('ui.save.workingChanged');
              return guard();
            }),
      },
    );
    if (!('commit' in published)) return published;
    const { commit } = published;
    if (completion) return { ok: true, commit, files, detail: t('ui.save.markBuiltDone') };
    try {
      const unsafeAfter = await savePathReason(root, files);
      if (unsafeAfter) return await settle({ ok: false, commit, files, detail: unsafeAfter });
      // The commit holds the reviewed tree: a working file a hook changed since then is not in it.
      const after = await saveTree(root, git, commit, files, join(folder, 'after'));
      if ((await treePaths(git, commit, after.tree)).length)
        return await settle({ ok: false, commit, files, detail: t('ui.save.workingChanged') });
      const detail = t('ui.save.done', { files: names(files) });
      return await settle({ ok: true, commit, files, detail });
    } catch {
      return await settle({ ok: false, commit, files, detail: t('ui.save.afterUnknown') });
    }
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Distinct staging and its ancestors stay (reset affects descendants); report paths and read
 * failures. The commit holds the reviewed tree, so staging that differs from it and from the base
 * is the person's own.
 */
async function followIndex(
  git: Git,
  prefix: string,
  commit: string,
  base: string,
  pathsFile: string,
  files: string[],
) {
  const read = async (tree: string) =>
    (await git(['diff-index', '--cached', '--name-only', '--no-renames', '-z', tree]))
      .split('\0')
      .filter(Boolean);
  let paths: string[];
  let staged: string[];
  try {
    const [pending, fromBase] = await Promise.all([read(commit), read(base)]);
    const kept = pending.filter((path) => fromBase.includes(path));
    const follows = (path: string) =>
      !kept.some((stay) => stay === path || stay.startsWith(`${path}/`));
    const local = (path: string) => (prefix ? posix.relative(prefix, path) : path);
    paths = pending.filter(follows).map(local);
    staged = pending.filter((path) => path.startsWith(prefix) && !follows(path)).map(local);
  } catch {
    return { left: files, unread: true, staged: [] as string[] };
  }
  try {
    if (paths.length) {
      await writeFile(pathsFile, `${paths.join('\0')}\0`);
      await git([
        'reset',
        '-q',
        commit,
        `--pathspec-from-file=${pathsFile}`,
        '--pathspec-file-nul',
      ]);
    }
    return { left: [] as string[], unread: false, staged, updated: paths.length > 0 };
  } catch {
    return { left: paths, unread: false, staged };
  }
}
