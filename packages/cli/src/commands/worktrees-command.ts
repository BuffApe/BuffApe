// `ape worktrees [clean] [--size] [--json]`: every linked worktree of this repository (the
// studio's and any other) and whether it can go; `clean` removes the merged, clean, unused ones.
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Command } from 'commander';
import { findRoot } from '../project.ts';
import { defaultMergeTools } from './change-merge.ts';
import { type Holders, removeMerged, type TreeFact, treeFacts } from './worktree-sweep.ts';
import { t, worktreesLocale } from './worktrees-command.en.ts';

export interface WorktreesOptions {
  json?: boolean;
  size?: boolean;
}

export interface WorktreeLine {
  path: string;
  branch: string | null;
  change: string | null;
  state: TreeFact['state'];
  /** Bytes on disk, with `--size`: links are counted as themselves and never followed. */
  bytes?: number | null;
}

export interface WorktreesAnswer {
  ok: boolean;
  worktrees: WorktreeLine[];
  error?: string;
}

/** Exit codes: 0 done (kept worktrees are not a failure), 1 a removal failed, 2 nothing could be read. */
const exitOf = (answer: WorktreesAnswer, cleaning: boolean) =>
  !answer.ok ? 2 : cleaning && answer.worktrees.some((w) => w.state === 'unknown') ? 1 : 0;

async function folderBytes(path: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const inner = join(path, entry.name);
    if (entry.isDirectory()) total += await folderBytes(inner);
    else total += (await lstat(inner)).size;
  }
  return total;
}

const line = async (fact: TreeFact, size: boolean): Promise<WorktreeLine> => ({
  path: fact.path,
  branch: fact.branch ?? null,
  change: fact.change ?? null,
  state: fact.state,
  ...(size && fact.state !== 'removed'
    ? { bytes: await folderBytes(fact.path).catch(() => null) }
    : {}),
});

/** Read (and with `clean`, remove) the worktrees of the repository at `root`. */
export async function worktreesAnswer(
  root: string,
  { clean = false, size = false, holders }: { clean?: boolean; size?: boolean; holders?: Holders },
): Promise<WorktreesAnswer> {
  const facts = await treeFacts(root, holders ? { holders } : {});
  // treeFacts answers [] when git cannot list the worktrees: tell that apart from "none".
  if (!facts.length && !(await listable(root)))
    return { ok: false, worktrees: [], error: t('worktrees.unreadable') };
  const after = clean ? await removeMerged(root, facts) : facts;
  return { ok: true, worktrees: await Promise.all(after.map((fact) => line(fact, size))) };
}

const listable = (root: string) =>
  defaultMergeTools.git(root, ['worktree', 'list', '--porcelain', '-z']).then(
    () => true,
    () => false,
  );

const megabytes = (bytes: number) =>
  new Intl.NumberFormat(worktreesLocale(), {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: 0,
  }).format(bytes / 1_000_000);

/** The text a person reads. */
export function worktreesText(answer: WorktreesAnswer, cleaning: boolean): string {
  if (!answer.ok) return answer.error ?? t('worktrees.unreadable');
  if (!answer.worktrees.length) return t('worktrees.none');
  const rows = answer.worktrees.map((w) =>
    [
      t(`worktrees.state.${w.state}`).padEnd(18),
      (w.branch ?? t('worktrees.detached')).padEnd(28),
      w.path,
      typeof w.bytes === 'number' ? `  ${megabytes(w.bytes)}` : '',
    ].join(' '),
  );
  const lines = [t('worktrees.count', { count: answer.worktrees.length }), ...rows];
  if (!cleaning) return lines.join('\n');
  const kept = answer.worktrees.filter((w) => w.state !== 'removed');
  const removed = answer.worktrees.length - kept.length;
  lines.push(
    '',
    t('worktrees.cleaned', { removed, kept: t('worktrees.count', { count: kept.length }) }),
    ...kept.map((w) =>
      t('worktrees.kept', {
        path: w.path,
        why: t(
          `worktrees.why.${w.state === 'merged' ? 'unknown' : w.state}` as 'worktrees.why.unknown',
        ),
      }),
    ),
  );
  return lines.join('\n');
}

async function run(clean: boolean, options: WorktreesOptions): Promise<void> {
  let root: string;
  try {
    root = findRoot();
  } catch {
    root = process.cwd();
  }
  const answer = await worktreesAnswer(root, { clean, size: Boolean(options.size) });
  process.exitCode = exitOf(answer, clean);
  process.stdout.write(
    options.json ? `${JSON.stringify(answer, null, 2)}\n` : `${worktreesText(answer, clean)}\n`,
  );
}

/** `ape worktrees` and `ape worktrees clean` on the CLI's program. */
export function addWorktreesCommand(program: Command): void {
  const worktrees = program
    .command('worktrees')
    .description(t('worktrees.help'))
    .option('--size', t('worktrees.size'))
    .option('--json', t('worktrees.json'))
    .action((options: WorktreesOptions) => run(false, options));
  worktrees
    .command('clean')
    .description(t('worktrees.cleanHelp'))
    .option('--size', t('worktrees.size'))
    .option('--json', t('worktrees.json'))
    .action((options: WorktreesOptions) => run(true, options));
}

export { exitOf as worktreesExit };
