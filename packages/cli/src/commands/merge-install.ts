import { existsSync, lstatSync } from 'node:fs';
import { lstat, symlink, unlink } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import type { MergeGit } from './change-merge.ts';
import { boundedTail, cut } from './change-merge-failure.ts';
import { refusing } from './merge-check.ts';
import { linkMainPackages } from './merge-install-links.ts';
import { type InstallRefusal, installPlan, type Relink } from './merge-install-rules.ts';
import { type InstallExtra, storeInstall, WorktreeInstallError } from './ui/chat/install.ts';

/** How a merged commit's install ended, when it did not: closed, and each has its own sentence. */
export type InstallFailureKind = 'install' | 'installRefused' | 'installTimeout';
/**
 * A merge failure (`MergeFailure`) of the install: `name` is the rule that refused, `seconds` the
 * limit, and `tail` pnpm's error line, or for a `package` refusal the package's name, bounded and
 * redacted (empty for another refusal or a timeout).
 */
export interface InstallFailure {
  kind: InstallFailureKind;
  name?: InstallRefusal;
  seconds?: number;
  tail: string;
}
export type MergeInstall =
  | { ok: true; installed: boolean }
  | { ok: false; failure: InstallFailure };
const failed = (failure: InstallFailure): MergeInstall => ({ ok: false, failure });

/** The longest a merge waits for its install: the change worktree's limit. */
export const INSTALL_LIMIT = 10 * 60_000;

export interface InstallOptions {
  git: MergeGit;
  /** Main's commit: its lockfile and workspace list decide whether anything is installed. */
  before: string;
  /** The product root: pnpm is found outside it and gets none of its `.env`. */
  root: string;
  /** The merge's stop: it ends pnpm's whole tree. */
  signal?: AbortSignal;
  /** Where pnpm is looked for; the tests give their own. */
  source?: NodeJS.ProcessEnv;
  limit?: number;
}

const plainFile = (path: string) => {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};

/**
 * pnpm takes this folder as its project (`--dir`) and as its workspace, or no workspace: never a
 * folder above the checkout.
 */
const pinned = (dir: string): InstallExtra =>
  existsSync(join(dir, 'pnpm-workspace.yaml'))
    ? { env: { NPM_CONFIG_WORKSPACE_DIR: dir }, dir: true }
    : { args: ['--ignore-workspace'], dir: true };

/**
 * Each patch on disk is main's file, byte for byte (no line-ending or other filter: pnpm reads the
 * bytes); one missing in main is not.
 */
async function mainPatches(dir: string, patches: string[], { git, before }: InstallOptions) {
  if (!patches.length) return true;
  try {
    const disk = await git(dir, ['hash-object', '--no-filters', '--', ...patches]);
    const main = await git(dir, ['rev-parse', ...patches.map((file) => `${before}:./${file}`)]);
    return disk === main;
  } catch {
    return false;
  }
}

/** Point a link pnpm made from the checkout's folder at main's folder instead; only a link is replaced. */
async function relink({ at, target }: Relink) {
  if (!(await lstat(at)).isSymbolicLink()) throw new Error('not a link');
  await unlink(at);
  await symlink(target, at, 'junction');
}

/**
 * `installPlan` with main's lockfile and package.json at its commit. A commit that tracks any
 * `node_modules` path (a link Git checked out, say) is refused first: pnpm writes only there, in
 * folders it must make itself.
 */
async function planned(
  top: string,
  dir: string,
  main: string | undefined,
  options: InstallOptions,
) {
  const { git, before } = options;
  const modules = [':(glob)**/node_modules', ':(glob)**/node_modules/**'];
  if (await git(top, ['ls-files', '--', ...modules])) return { refused: 'link' as const };
  const show = (name: string) =>
    git(dir, ['show', `${before}:./${name}`], 64 * 1024 * 1024).catch(() => undefined);
  const plan = installPlan(top, dir, {
    dir: main,
    lock: await show('pnpm-lock.yaml'),
    manifest: await show('package.json'),
  });
  if ('refused' in plan || (await mainPatches(dir, plan.patches, options))) return plan;
  return { refused: 'patch' as const };
}

/**
 * Install the packages of the commit checked out in `checkout` (a product root in a checkout of
 * the repository), from this computer's store only, when its `pnpm-lock.yaml` or
 * `pnpm-workspace.yaml` differs from main's commit: otherwise nothing runs. `main` is main's
 * folder for the same product root, where a link main's lockfile has too keeps pointing. pnpm
 * runs offline with the lockfile frozen and no scripts or pnpmfile, in the folder that holds the
 * lockfile and with that folder as its only workspace; the files it reads must pass
 * `installPlan` first. Shared by every door that installs a merged commit.
 */
export async function installMerged(
  checkout: string,
  main: string | undefined,
  options: InstallOptions,
): Promise<MergeInstall> {
  const { git, before } = options;
  let top: string;
  try {
    // From `checkout`, so both are spelled alike (a short Windows name stays short).
    top = resolve(checkout, await git(checkout, ['rev-parse', '--show-cdup']));
  } catch {
    return failed({ kind: 'install', tail: '' });
  }
  const dir = [checkout, top].find((folder) => plainFile(join(folder, 'pnpm-lock.yaml')));
  if (!dir) return { ok: true, installed: false };
  const files = ['pnpm-lock.yaml', 'pnpm-workspace.yaml'];
  let plan: ReturnType<typeof installPlan>;
  try {
    const mainDir = main && resolve(main, relative(checkout, dir));
    if (!(await git(dir, ['diff', '--name-only', before, 'HEAD', '--', ...files]))) {
      // Nothing to install: the checkout links main's installed packages, so a check finds them.
      if (main && mainDir)
        await linkMainPackages(top, resolve(main, relative(checkout, top)), dir, mainDir);
      return { ok: true, installed: false };
    }
    plan = await planned(top, dir, mainDir, options);
  } catch {
    return failed({ kind: 'install', tail: '' });
  }
  if ('refused' in plan) {
    // The package's name as the branch wrote it: free text, so as bounded and redacted as a tail.
    const named = plan.package ? boundedTail(cut(plan.package, 214), refusing(dir)) : '';
    return failed({ kind: 'installRefused', name: plan.refused, tail: named });
  }
  const limit = options.limit ?? INSTALL_LIMIT;
  try {
    await storeInstall(options.root, options.source, limit, pinned(dir))(dir, options.signal);
    for (const link of plan.relinks) await relink(link);
  } catch (error) {
    if (error instanceof WorktreeInstallError && error.key === 'chat.installSlow')
      return failed({ kind: 'installTimeout', seconds: Math.round(limit / 1000), tail: '' });
    const reason = error instanceof WorktreeInstallError ? error.reason : '';
    return failed({ kind: 'install', tail: boundedTail(reason, refusing(dir)) });
  }
  return { ok: true, installed: true };
}
