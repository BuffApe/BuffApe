// The `ape prototype prune` command: its flags, its words and its JSON (AI_NATIVE.md).
import type { Command } from 'commander';
import { findRoot } from '../../project.ts';
import { printJson } from '../json.ts';
import { type PruneResult, pruneSnapshots } from './prune.ts';
import { pruneText } from './prune-words.ts';

/** The person's summary of a prune. */
export function pruneLine(result: PruneResult): string {
  const count = result.removed.length;
  if (count === 0) return pruneText('prune.nothing');
  const folders = result.removed.join(', ');
  return pruneText(result.dryRun ? 'prune.wouldRemove' : 'prune.removed', { count, folders });
}

interface PruneFlags {
  dryRun?: boolean;
  json?: boolean;
}

export function addPruneCommand(prototype: Command): void {
  prototype
    .command('prune')
    .description(pruneText('prune.help'))
    .option('--dry-run', pruneText('prune.dryRunHelp'))
    .option('--json', pruneText('prune.jsonHelp'))
    .action(async (flags: PruneFlags) => {
      const work = async () => pruneSnapshots(findRoot(), { dryRun: flags.dryRun === true });
      if (flags.json) return printJson(work);
      console.log(pruneLine(await work()));
    });
}
