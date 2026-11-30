import { lstatSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { type MergePreview, mergePreviewSchema } from '@buffcore/contracts/workbench';
import { readChange } from '../change-file.ts';
import { context, hasMerge } from '../change-merge.ts';
import { mergeLockName } from '../change-merge-lock.ts';
import { mainCommit } from '../main-ref.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { readRecord } from './autopilot-records.ts';
import { boundedText, FileTooLarge } from './bounded-text.ts';
import { plainPath } from './chat/store.ts';
import { deferredCheck } from './deferred-checks.ts';
import { mergeHeld, mergeHoldPath } from './merge-hold.ts';
import { worktreeMerge } from './worktrees.ts';

const planLimit = 64 * 1024;
const recordLimit = 512 * 1024;
const git = (root: string, args: string[], maxBuffer?: number) =>
  hostGit(root, args, { timeout: 10_000, env: localGitEnv, maxBuffer });
const line = async (root: string, args: string[]) => (await git(root, args)).trim();

function namedChecks(commands: string[], visible: Set<string>) {
  const names = commands.filter((command) => command.length <= 512 && visible.has(command));
  const shown = names.slice(0, 20);
  return { commands: shown, more: commands.length - shown.length };
}

async function previewChecks(root: string, branch: string, head: string) {
  const name = `${basename(branch)}.md`;
  const plan = plainPath(join(plainPath(join(root, 'plan')), 'changes'));
  const publicFile = plainPath(join(plan, name));
  let publicCommands: readonly string[] = [];
  try {
    const publicChange = readChange(name, boundedText(publicFile, planLimit));
    if ('doneWhen' in publicChange) publicCommands = publicChange.doneWhen;
  } catch (error) {
    if (error instanceof FileTooLarge) throw error;
  }
  const text = await git(root, ['show', `${head}:./plan/changes/${name}`], planLimit);
  const declared = readChange(name, text);
  if ('field' in declared) return null;
  // Branch-only commands may contain words the Work viewer has never been shown.
  const publicChecks = new Set(publicCommands);
  const before: string[] = [];
  const after: string[] = [];
  const visible = new Set<string>();
  for (const command of declared.doneWhen) {
    const split = deferredCheck(command);
    if (split.before) before.push(split.before);
    if (split.after) after.push(split.after);
    if (publicChecks.has(command)) {
      if (split.before) visible.add(split.before);
      if (split.after) visible.add(split.after);
    }
  }
  return { before: namedChecks(before, visible), after: namedChecks(after, visible) };
}

function busy(
  root: string,
  path: string | undefined,
  change: string,
  head: string,
  ahead: number,
  held: boolean,
) {
  if (!path) return true;
  try {
    if (lstatSync(join(dirname(path), mergeLockName), { throwIfNoEntry: false })) return true;
    const record = readRecord(root, recordLimit);
    return (
      !record ||
      (ahead > 0 &&
        record.pending.some(
          (p) => p.change === change && p.head === head && !(p.automatic && held),
        ))
    );
  } catch (error) {
    return error instanceof FileTooLarge ? ('limited' as const) : true;
  }
}

/** Read-only. The file count is repository-wide, with no file paths in the response. */
export async function mergePreview(root: string, change: string): Promise<MergePreview> {
  const { tree, main: checkout } = await context(root, change, line);
  const [main, head] = await Promise.all([
    mainCommit(root, line),
    line(root, ['show-ref', '--verify', '--hash', `refs/heads/${tree.branch}`]),
  ]);
  const [counts, files, checks, merging] = await Promise.all([
    line(root, ['rev-list', '--left-right', '--count', `${main}...${head}`]),
    git(root, [
      'diff',
      '--name-only',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=none',
      '-z',
      `${main}...${head}`,
      '--',
    ]),
    previewChecks(root, tree.branch, head).catch((error: NodeJS.ErrnoException) =>
      error instanceof FileTooLarge || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        ? ('limited' as const)
        : null,
    ),
    checkout && hasMerge(checkout.path, line),
  ]);
  const [behind, ahead] = counts.split(/\s+/).map(Number);
  const path = mergeHoldPath(root);
  const held = mergeHeld(path);
  const mergingNow = Boolean(merging) || busy(root, path, change, head, ahead ?? 0, held);
  return mergePreviewSchema.parse({
    change,
    filesChanged: files.split('\0').length - 1,
    behind,
    merge: worktreeMerge(root, tree.branch, main, head),
    held,
    busy: Boolean(mergingNow),
    checks: checks === 'limited' ? null : checks,
    ...(checks === 'limited' || mergingNow === 'limited' ? { limited: true } : {}),
  });
}
