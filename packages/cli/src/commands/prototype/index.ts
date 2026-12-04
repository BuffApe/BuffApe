import type { Command } from 'commander';
import { type DataFlags, data } from './data.ts';
import { exportCommit } from './export.ts';
import { t } from './messages.ts';
import { addPruneCommand } from './prune-command.ts';
import { sceneTimeoutSeconds } from './scene-render.ts';
import { type SnapshotFlags, snapshot } from './snapshot-command.ts';
import { pagesFlag } from './snapshot-pace.ts';
import { addVersionCommands } from './version-commands.ts';

/** The prototype's snapshots, data and repository version records (PROTOTYPE.md). */
export function addPrototypeCommand(program: Command): void {
  const prototype = program.command('prototype').description(t('prototype.help'));
  addVersionCommands(prototype);
  addPruneCommand(prototype);
  prototype
    .command('snapshot')
    .description('Screenshot each scene in each theme and run the checks (needs ape dev running)')
    .option(
      '--scene <pattern>',
      t('prototype.sceneHelp'),
      (value: string, previous: string[] = []) => [...previous, value],
    )
    .option('--scene-timeout <seconds>', t('prototype.sceneTimeoutHelp'), sceneTimeoutSeconds)
    .option('--pages <n>', t('prototype.pagesHelp'), pagesFlag)
    .option('--own-first', t('prototype.ownFirstHelp'))
    .option('--full', t('prototype.fullHelp'))
    .option('--remake', "make the last committed snapshot's screenshots again, from this commit")
    .option('--json', 'the result as JSON; exit 0 passed, 1 a check failed, 2 could not run')
    .action((flags: SnapshotFlags) => snapshot(flags));
  prototype
    .command('export [commit]')
    .description(
      'A commit (the one checked out, unchanged) as static files that run from a plain file server',
    )
    .option('--out <dir>', 'where to write it (default dist/prototype-<commit>)')
    .option('--base <path>', t('prototype.baseHelp'))
    .action(exportCommit);
  prototype
    .command('data')
    .description(t('prototype.dataHelp'))
    .option('--change <id>', t('prototype.changeHelp'))
    .option('--check', t('prototype.checkHelp'))
    .option(
      '--json',
      'as JSON, for tools and agents; exit 0 ok, 1 changed with --check, 2 could not run',
    )
    .action((flags: DataFlags) => data(flags));
}
