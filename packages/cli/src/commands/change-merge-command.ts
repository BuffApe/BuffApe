import type { Command } from 'commander';
import { findRoot } from '../project.ts';
import { t } from './change-merge.en.ts';
import { mergeOne } from './change-merge.ts';
import { mergeText, mergeView } from './ui/snapshot-view.ts';

export function addChangeMergeCommand(command: Command): void {
  command
    .command('merge <id>')
    .description(t('change.merge.help'))
    .option('--json', t('change.merge.json'))
    .action(async (id: string, _options: { json?: boolean }, subcommand: Command) => {
      const result = await mergeOne(findRoot(), id);
      console.log(
        subcommand.optsWithGlobals().json
          ? JSON.stringify(mergeView(result))
          : result.ok
            ? [
                t('change.merge.done', { change: id, commit: result.commit }),
                ...(result.message ? [result.message] : []),
                ...(result.snapshotRequired ? [t('change.merge.snapshot')] : []),
              ].join('\n')
            : [mergeText(result), ...(result.message ? [result.message] : [])].join('\n'),
      );
      process.exitCode = result.ok ? 0 : 1;
    });
}
