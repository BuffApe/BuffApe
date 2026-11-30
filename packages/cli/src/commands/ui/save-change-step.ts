import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { Viewer } from '@buffcore/contracts/workbench';
import { autoDeclarations } from './autopilot-declarations.ts';
import { autoProtection } from './autopilot-protection.ts';
import {
  changePathsAllowed,
  changeSavePaths,
  changeSaveRef,
  cleanChangeTip,
  clearChangeSaveNotices,
  hasChangeSaveNotice,
} from './save-change.ts';
import { commitFiles, type SaveOptions } from './save-commit.ts';
import { gitFor } from './save-git.ts';
import { type AutomaticSave, guard } from './save-guard.ts';
import { t } from './save-messages.ts';
import { samePaths } from './save-tree.ts';

function notSaved(count?: number) {
  return {
    ok: false as const,
    count,
    detail: count === undefined ? t('ui.save.unreadable') : t('ui.save.unsaved', { count }),
  };
}

export function operationInProgress(gitDir: string) {
  return [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'rebase-merge',
    'rebase-apply',
    'sequencer',
  ].some((part) => existsSync(join(gitDir, part)));
}

export async function saveChangeStep(
  root: string,
  change: string,
  viewer: Viewer | undefined,
  automatic: AutomaticSave | undefined,
  options: SaveOptions,
) {
  let count: number | undefined;
  try {
    if (!automatic && !hasChangeSaveNotice(root, change)) return notSaved();
    const found = await changeSavePaths(root, change);
    const { paths: files } = found;
    count = files.length;
    if (!count) {
      clearChangeSaveNotices(root, change);
      const clean = automatic && (await cleanChangeTip(root, change, found));
      return { ok: true as const, count, files: [], ...clean, detail: t('ui.save.empty') };
    }
    const ref = await changeSaveRef(root, change, found);
    if (!ref) return notSaved(count);
    const git = gitFor(found.tree, viewer, true);
    const gitDir = (await git(['rev-parse', '--absolute-git-dir'])).trim();
    const ready = async () =>
      operationInProgress(gitDir)
        ? t('ui.save.exact')
        : guard(root, git, automatic, false, { ref, change });
    if (await ready()) return notSaved(count);
    const head = (await git(['rev-parse', '--verify', 'HEAD'])).trim();
    if (!(await changePathsAllowed(root, git, head, found))) return notSaved(count);
    if (automatic) await autoProtection(root, files);
    const saveOptions: SaveOptions = {
      ...options,
      target: {
        ref,
        change,
        levelFile: posix.join(found.offset, 'plan/agents.md'),
        allowed: automatic?.allowed,
        beforePublish: async () => {
          const latest = await changeSavePaths(root, change);
          if (
            (await changeSaveRef(root, change, latest)) !== ref ||
            !samePaths(latest.paths, files) ||
            !(await changePathsAllowed(root, git, head, latest))
          )
            return t('ui.save.exact');
          if (automatic) await autoProtection(root, files);
          return ready();
        },
      },
      review: automatic
        ? (base, tree) =>
            autoDeclarations(
              join(found.tree, found.offset),
              base,
              tree,
              localFiles(files, found.offset),
            )
        : undefined,
    };
    const build = { step: 'build' } as const;
    // The Save action and Autopilot both select the entire set. Confirm its exact fingerprint
    // through the same preview and commit checks as the other reviewed steps.
    const preview = await commitFiles(found.tree, git, build, head, files, ready, saveOptions);
    if (!('fingerprint' in preview) || !preview.fingerprint) return notSaved(count);
    const result = await commitFiles(
      found.tree,
      git,
      { ...build, fingerprint: preview.fingerprint },
      head,
      files,
      ready,
      saveOptions,
    );
    const commit = 'commit' in result ? result.commit : undefined;
    const remaining = await changeSavePaths(root, change).then(
      (latest) => latest.paths.length,
      () => undefined,
    );
    if (result.ok && remaining === 0) {
      clearChangeSaveNotices(root, change);
      return { ...result, count: 0 };
    }
    return {
      ...notSaved(remaining || (commit ? undefined : count)),
      ...(commit ? { commit } : {}),
    };
  } catch {
    return notSaved(count);
  }
}

function localFiles(files: string[], offset: string) {
  if (!offset) return files;
  const prefix = `${offset}/`;
  return files.flatMap((file) => (file.startsWith(prefix) ? [file.slice(prefix.length)] : []));
}
