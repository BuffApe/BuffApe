// Save for a change kept in its own checkout: it commits, on the change's branch in that checkout,
// the snapshot files of the run this studio watched and nothing else (docs/plans/snapshot-
// worktree.md, 2.5). A coding turn can write those files between the run and the click, so Save
// commits only what the run's proof still names, and says to snapshot again when anything differs.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Viewer } from '@buffcore/contracts/workbench';
import type { z } from 'zod';
import {
  checkReviewProof,
  type ReviewProof,
  snapshotContents,
  snapshotSource,
} from '../prototype/review-snapshot.ts';
import { boundShots, shotsMatch } from '../prototype/snapshot-shots.ts';
import { requireFinishedReport } from '../prototype/snapshot-trust.ts';
import { authorityGitBytes } from './authority-git.ts';
import { HostSaveRefusal } from './host-save.ts';
import { mergeEvent } from './merge-events.ts';
import { linkedCheckout, linkedRefusal, type PrototypeSource } from './prototype-review.ts';
import type { saveBody } from './save-body.ts';
import { operationInProgress } from './save-change-step.ts';
import { commitFiles, type SaveOptions } from './save-commit.ts';
import { failure } from './save-failure.ts';
import { changedFiles } from './save-files.ts';
import { gitFor } from './save-git.ts';
import { guard } from './save-guard.ts';
import { names, t } from './save-messages.ts';
import { protectedSaveFiles, SaveRefusal } from './save-protection.ts';

type Asked = z.infer<typeof saveBody>;
const FILES = ['report.json', 'data.json', 'design.json'] as const;
type Held = { folder: string; proof: ReviewProof; digests: Partial<Record<string, string>> };

/** What each studio's last passing snapshot of a change in its own checkout took. */
const held = new Map<string, Held>();
const keyOf = (root: string, change: string) => `${realpathSync.native(root)}\0${change}`;
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** The run folder's own files, each read as a regular file; design.json may be absent. */
function readFolder(directory: string) {
  if (realpathSync.native(directory) !== directory) throw new Error('Linked review artifacts');
  const digests: Held['digests'] = {};
  for (const name of FILES) {
    try {
      const file = join(directory, name);
      if (!lstatSync(file).isFile()) throw new Error('Not a review file');
      digests[name] = sha256(readFileSync(file));
    } catch (error) {
      if (name !== 'design.json' || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return digests;
}

/** Called when a run in its own checkout passes: its folder, proof and file hashes. */
export function rememberLinkedSnapshot(
  root: string,
  source: Pick<PrototypeSource, 'change' | 'checkout'>,
  folder: string | undefined,
  proof: ReviewProof,
) {
  const key = keyOf(root, source.change);
  try {
    if (!folder) throw new Error('Missing review artifacts');
    held.set(key, { folder, proof, digests: readFolder(resolve(source.checkout, folder)) });
  } catch {
    held.delete(key);
  }
}

/** A new run takes the old one's place: only the newest run can be saved. */
export const forgetLinkedSnapshot = (root: string, change: string) =>
  held.delete(keyOf(root, change));

/**
 * The recheck, run before the preview and again just before the commit: the report, data and
 * design are the bytes the run ended with, the proof names this checkout and its source, and every
 * PNG matches the report's own hashes.
 */
function stillHolds(checkout: string, change: string, run: Held): boolean {
  try {
    const directory = resolve(checkout, run.folder);
    const now = readFolder(directory);
    if (FILES.some((name) => now[name] !== run.digests[name])) return false;
    const saved = snapshotContents(
      readFileSync(join(directory, 'report.json')),
      readFileSync(join(directory, 'data.json')),
    );
    const { report } = saved;
    requireFinishedReport(report, basename(directory));
    if (basename(directory) !== report.commit) return false;
    checkReviewProof(
      checkout,
      change,
      snapshotSource(checkout, report, authorityGitBytes),
      saved.fingerprints,
      run.proof,
    );
    return report.scenes.every((scene) => {
      const shots = boundShots(report.commit, scene);
      return !!shots && shotsMatch(directory, shots);
    });
  } catch {
    return false;
  }
}

/**
 * A prototype save for a change kept in its own checkout. Undefined: the change lives on main, so
 * the ordinary save goes on. `run` is the studio's one-save-at-a-time lock.
 */
export async function linkedSaveReply(
  root: string,
  body: Asked,
  run: <T>(save: () => Promise<T>) => Promise<T | { ok: false; detail: string }>,
  viewer?: Viewer,
  options: SaveOptions = {},
) {
  const { change } = body;
  const refusal = body.step !== 'build' && change && linkedRefusal(root, change);
  if (!change || !refusal) return undefined;
  const snapshot = held.get(keyOf(root, change));
  const place = body.step === 'prototype' && snapshot ? linkedCheckout(root, change) : undefined;
  if (!snapshot || !place) return { ok: false as const, detail: refusal };
  return run(() => saveSnapshot(root, place.path, change, snapshot, body, viewer, options));
}

type Git = ReturnType<typeof gitFor>;
const refuse = (detail: string) => ({ ok: false as const, detail });

/** The files this run may commit (its folder's own, changed since HEAD) and what else is changed. */
async function runFiles(git: Git, head: string, snapshot: Held) {
  const own = FILES.flatMap((name) =>
    snapshot.digests[name] ? [`${snapshot.folder}/${name}`] : [],
  );
  const changed = await changedFiles(git, head);
  const files = changed.filter((file) => own.includes(file));
  return { files, other: changed.filter((file) => !files.includes(file)) };
}

/** The change's branch checked out here, with the guard that every step of the save asks again. */
async function branchOf(git: Git, root: string, change: string) {
  const branch = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim();
  if (branch !== `change/${change}` && !branch.startsWith(`change/${change}-`)) return;
  const ref = `refs/heads/${branch}`;
  const gitDir = (await git(['rev-parse', '--absolute-git-dir'])).trim();
  // A merge, rebase or cherry-pick under way is not saved over (as the build save does).
  const ready = async () =>
    operationInProgress(gitDir)
      ? t('ui.save.exact')
      : guard(root, git, undefined, false, { ref, change });
  return { ref, ready };
}

type Where = { root: string; checkout: string; change: string; git: Git; snapshot: Held };
type Branch = NonNullable<Awaited<ReturnType<typeof branchOf>>>;

async function commitRun(
  where: Where,
  branch: Branch,
  head: string,
  selection: { files: string[]; other: string[]; rest: string },
  body: Asked,
  options: SaveOptions,
) {
  const { root, checkout, change, git, snapshot } = where;
  const { files, other, rest } = selection;
  const fingerprint =
    'fingerprint' in body && body.fingerprint ? { fingerprint: body.fingerprint } : {};
  const result = await commitFiles(
    checkout,
    git,
    { step: 'prototype', ...fingerprint },
    head,
    files,
    branch.ready,
    {
      ...options,
      target: {
        ref: branch.ref,
        change,
        levelFile: 'plan/agents.md',
        // Asked again just before the branch moves: the files must still be the run's.
        beforePublish: async () =>
          stillHolds(checkout, change, snapshot) ? branch.ready() : t('ui.save.snapshotAgain'),
      },
    },
  );
  if (result.ok && 'commit' in result) mergeEvent('save', root);
  return {
    ...result,
    candidates: files,
    other,
    detail: [result.detail, rest].filter(Boolean).join('\n'),
  };
}

async function saveSnapshot(
  root: string,
  checkout: string,
  change: string,
  snapshot: Held,
  body: Asked,
  viewer: Viewer | undefined,
  options: SaveOptions,
) {
  try {
    if (!stillHolds(checkout, change, snapshot)) return refuse(t('ui.save.snapshotAgain'));
    const git = gitFor(checkout, viewer, true);
    const branch = await branchOf(git, root, change);
    if (!branch) return refuse(t('ui.save.exact'));
    const head = (await git(['rev-parse', '--verify', 'HEAD'])).trim();
    const { files, other } = await runFiles(git, head, snapshot);
    const asked = 'files' in body ? body.files : undefined;
    if (asked && (asked.length !== files.length || asked.some((file) => !files.includes(file))))
      return refuse(t('ui.save.exact'));
    const notReady = await branch.ready();
    if (notReady) return refuse(notReady);
    const held = await protectedSaveFiles(git, head, files);
    if (held.length) return refuse(t('ui.save.protected', { files: names(held) }));
    const rest = other.length
      ? t('ui.save.other', { count: other.length, files: names(other) })
      : '';
    if (!files.length)
      return {
        ok: true as const,
        files: [],
        other,
        detail: [t('ui.save.empty'), rest].filter(Boolean).join('\n'),
      };
    const where = { root, checkout, change, git, snapshot };
    return await commitRun(where, branch, head, { files, other, rest }, body, options);
  } catch (error) {
    if (error instanceof HostSaveRefusal) return error.result();
    if (error instanceof SaveRefusal) return refuse(error.message);
    return failure(error);
  }
}
