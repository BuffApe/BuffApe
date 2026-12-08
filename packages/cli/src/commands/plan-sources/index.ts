// `ape plan sources add <path...>`: bring the files a person planned with elsewhere into
// plan/sources/, where the planning agent reads them first (ape-plan-change).
import type { Command } from 'commander';
import { findRoot } from '../../project.ts';
import { addSources } from './add.ts';
import { collectSources } from './collect.ts';
import { SourcesRefused, t } from './messages.ts';

/** The lines the command prints for an addition (the studio shows its own chips). */
export function addedLines(result: {
  added: readonly string[];
  kept: readonly string[];
  skipped: readonly string[];
}): string[] {
  const lines = result.added.length
    ? [t('planSources.added', { count: result.added.length }), ...result.added.map((p) => `  ${p}`)]
    : [t('planSources.none')];
  if (result.kept.length) lines.push(t('planSources.kept', { files: result.kept.join(', ') }));
  if (result.skipped.length)
    lines.push(t('planSources.skipped', { files: result.skipped.join(', ') }));
  return lines;
}

export function planSourcesAdd(
  paths: readonly string[],
  { root = findRoot(), cwd = process.cwd(), log = console.log } = {},
): boolean {
  try {
    const collected = collectSources(paths, cwd);
    const result = addSources(root, collected.files);
    for (const line of addedLines({
      ...result,
      skipped: [...collected.skipped, ...result.skipped],
    }))
      log(line);
    return true;
  } catch (cause) {
    if (!(cause instanceof SourcesRefused)) throw cause;
    console.error(cause.message);
    process.exitCode = 1;
    return false;
  }
}

export function addPlanCommand(program: Command): void {
  const plan = program.command('plan').description(t('planSources.help'));
  plan
    .command('sources')
    .description(t('planSources.sourcesHelp'))
    .command('add <path...>')
    .description(t('planSources.addHelp'))
    .action((paths: string[]) => {
      planSourcesAdd(paths);
    });
}
