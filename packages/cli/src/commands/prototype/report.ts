// Where snapshots live (`prototype/snapshots/<commit>/`, in the repository) and the git facts
// that name them. A snapshot's `report.json` (and `data.json`) are committed; its screenshots are
// not (git ignores them): they stay on the computer that took them, and `--remake` makes them again.
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Frame, Surface } from '@buffcore/config';
import type { PrototypeProblem } from '@buffcore/contracts/prototype';
import { hostGitBytes } from '../safe-git.ts';
import type { LoadFailure } from './scene-errors.ts';
import type { SelectorRecord } from './selector.ts';
import { MISSES_FILE } from './selector-misses.ts';
import type { Matrix, MatrixReason } from './snapshot-matrix.ts';
import { recoverSnapshots } from './snapshot-storage.ts';

export interface SnapshotHint {
  scene: string;
  theme: string;
  mode: string;
  locale: string;
  detail: string;
}

/** What `report.json` holds, beside a snapshot's screenshots. */
export interface SnapshotReport {
  /** The commit checked out when the snapshot was taken: it names the folder. */
  commit: string;
  createdAt: string;
  /** Selected patterns, one string or several; a review snapshots every scene without a filter. */
  scene?: string | string[];
  /** Why a selected run could not complete an earlier full report. */
  partialReason?: string;
  /** Fingerprint of all scene inputs, including scenes that failed to render. */
  inputsFingerprint?: string;
  /** The design system's hash (`design.json` beside, `ape design check`): its tokens and components. */
  design?: string;
  /**
   * Whether the snapshot was taken over unsaved work (`unsavedWork`: anything uncommitted in the
   * repository besides the untracked files in this product's `prototype/snapshots/`). A version
   * records only a snapshot that says `false`: one that says `true`, or nothing (an older ape), was
   * not taken from a commit.
   */
  dirty?: boolean;
  /** `stand-in`: the run had no API, a scene that calls one drew its error. Absent: the product's own. */
  api?: 'stand-in';
  themes: string[];
  locales: string[];
  /** The looks the run drew (S3b): absent in an older report, which drew the full matrix. */
  matrix?: Matrix;
  /** Why it drew them: the default, `--full`, or a shared input changed since the last full report. */
  matrixReason?: MatrixReason;
  /** The shared inputs (F113c) of the last full report: this one's own when it is full. */
  fullInputs?: string;
  /** The selector's turns, picks with reasons, drops, or why it didn't run (S3c); absent: not asked. */
  selector?: SelectorRecord;
  scenes: {
    key: string;
    title: string;
    surface: Surface;
    frame: Frame;
    /** By look (`<theme>` in light mode, `<theme>.dark`): the path under `prototype/snapshots/`. */
    screenshots: Record<string, string>;
    /** The looks whose shot was cut at the height cap (`MAX_SHOT_HEIGHT`); absent when none was. */
    cut?: string[];
    fingerprint?: string;
    /** SHA-256 by look, matching the screenshot paths. */
    screenshotHashes?: Record<string, string>;
    /** Only an explicit false can be reused. */
    apiCalls?: boolean;
    /** The scene drew again after reaching its render deadline or failing to render. */
    retried?: true;
    /** The first render error's redacted line, when that is why it drew again. */
    retryError?: string;
    /** Failed module, known import chain and first error line, all redacted. */
    loadFailure?: LoadFailure;
    /** A page exception, without guessing whether import evaluation or runtime code caused it. */
    scriptError?: LoadFailure;
    /** The ancestor snapshot's folder (its source commit). */
    reusedFrom?: string;
    /** The looks this scene was drawn in (a reused scene keeps its own); absent: full. */
    matrix?: Matrix;
    /** The looks the selector added beyond the floor for this scene (S3c), `<theme>.<mode>.<locale>`. */
    extraLooks?: string[];
    /** The product's languages a full-matrix scene was not drawn in (its sample left them out). */
    languagesNotDrawn?: string[];
  }[];
  /** The ancestor commit that holds the exact report used for every reused scene. */
  reuseReport?: string;
  problems: PrototypeProblem[];
  /** Advisory font findings, present only when there are hints to review. */
  hints?: SnapshotHint[];
}

export interface RenderRetry {
  scene: string;
  /** The first error's redacted line. */
  error: string;
}

/** The scenes drawn again after a render error (a timeout leaves no line). */
export const renderRetries = (
  scenes: readonly { key: string; retryError?: string | undefined }[],
): RenderRetry[] =>
  scenes.flatMap(({ key, retryError }) => (retryError ? [{ scene: key, error: retryError }] : []));

export const snapshotsDir = (root: string) => join(root, 'prototype', 'snapshots');

/** A report's path under `prototype/snapshots/`: `<commit>/report.json`. */
export const reportPath = (report: Pick<SnapshotReport, 'commit'>) =>
  `${report.commit}/report.json`;

/** The screenshots that aren't on this computer (taken elsewhere, and not made again here yet). */
export function missingScreenshots(
  root: string,
  scenes: readonly { screenshots: Record<string, string> }[],
): string[] {
  recoverSnapshots(snapshotsDir(root));
  return scenes
    .flatMap((s) => Object.values(s.screenshots))
    .filter((path) => !existsSync(join(snapshotsDir(root), path)));
}

/** Authority callers supply their bounded executor; local reads go through safe-git.ts. */
export type GitRead = ((cwd: string, args: string[]) => Buffer) & {
  /** A replaying reader fetches this command with its round's others; a direct reader has none. */
  want?: (cwd: string, args: string[]) => void;
};
/** The command that resolves a name to its commit; callers share it so a replay fetches it once. */
export const commitArgs = (name: string) => [
  'rev-parse',
  '--verify',
  '--end-of-options',
  `${name}^{commit}`,
];
export const gitBytes = (cwd: string, args: string[], read?: GitRead): Buffer =>
  read ? read(cwd, args) : hostGitBytes(cwd, args);
/** A status or a read here runs none of the folder's hooks (a turn may have written them). */
export const git = (cwd: string, args: string[], read?: GitRead) =>
  gitBytes(cwd, args, read).toString('utf8').trim();

/** The short hash of the commit checked out. */
export function shortCommit(dir: string, commit = 'HEAD'): string {
  try {
    return git(dir, ['rev-parse', '--short', commit]);
  } catch {
    throw new Error('This repository has no commit yet: commit first, so a version can name one.');
  }
}

/** Whether the commit checked out is `commit` (a short or full hash). */
export function checkedOut(dir: string, commit: string): boolean {
  return git(dir, ['rev-parse', 'HEAD']).startsWith(commit);
}

/** Uncommitted changes anywhere in the repository, new files included, as `git status` lists them. */
export function uncommitted(dir: string): string[] {
  return git(dir, ['status', '--porcelain']).split('\n').filter(Boolean);
}

/**
 * Unsaved work anywhere in the repository (screens may import code from beside the product), as
 * `git status` lists it, except the untracked files in this product's own `prototype/snapshots/`:
 * the snapshot's output, not work. Ignored files (screenshots, `.ape/`) are not listed.
 */
export function unsavedWork(dir: string): boolean {
  const output = `${git(dir, ['rev-parse', '--show-prefix'])}prototype/snapshots/`;
  return unsavedEntries(dir, output).length > 0;
}

export function unsavedEntries(dir: string, output: string): string[] {
  return gitBytes(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'])
    .toString('utf8')
    .split('\0')
    .filter(
      (entry) =>
        entry !== '' &&
        !(entry.startsWith('?? ') && entry.slice(3).startsWith(output)) &&
        // The selector's misses (S3c) are learning, not work: committed or not, never unsaved.
        entry.slice(3) !== `${output}${MISSES_FILE}`,
    );
}

/** Refuse uncommitted changes: what follows must match the commit checked out. */
export function requireCommitted(dir: string, why: string): void {
  const changed = uncommitted(dir);
  if (changed.length === 0) return;
  const list = changed.slice(0, 5).join('\n  ');
  throw new Error(
    `Commit first: ${why}, and these changes aren't committed:\n  ${list}${changed.length > 5 ? '\n  …' : ''}`,
  );
}

/** The snapshot taken last, from its `report.json`; none when no snapshot was taken. */
export async function newestReport(root: string): Promise<SnapshotReport | undefined> {
  const dir = snapshotsDir(root);
  recoverSnapshots(dir);
  const folders = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const reports = await Promise.all(
    folders
      .filter((f) => f.isDirectory())
      .map((f) =>
        readFile(join(dir, f.name, 'report.json'), 'utf8').then(
          (text) => JSON.parse(text) as SnapshotReport,
          () => undefined,
        ),
      ),
  );
  return reports
    .filter((r) => r !== undefined)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}
