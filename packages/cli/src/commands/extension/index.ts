import type { Command } from 'commander';
import { t as compatibleT } from '../compatible.ts';
import { add } from './add.ts';
import { exportProduct } from './export.ts';
import { checkExtensionGrants } from './grant-check.ts';
import { newExtensionCommand } from './new.ts';
import { packCommand } from './pack.ts';
import { t } from './places-messages.ts';
import { approvePlacesCommand } from './places-terminal.ts';
import { remove } from './remove.ts';
import { t as shareText } from './share-text.ts';
import { t as stepsText } from './steps.ts';

/** `ape add`, `ape remove` and `ape export`: extensions in and out of a product (EXTENSIONS.md). */
export function addExtensionCommands(program: Command): void {
  program
    .command('extensions')
    .command('check')
    .description(stepsText('extension.check.command'))
    .option('--json', compatibleT('compatible.json'))
    .action(checkExtensionGrants);
  const extension = program.command('extension');
  extension
    .command('approve-places')
    .description(t('places.command'))
    .action(() => approvePlacesCommand());
  extension
    .command('new <key>')
    .description(shareText('share.new.command'))
    .action((key: string) => newExtensionCommand(key));
  extension
    .command('pack <key>')
    .description(shareText('share.pack.command'))
    .option('--out <folder>', shareText('share.pack.out'))
    .action((key: string, options: { out?: string }) => packCommand(key, options));
  program
    .command('add <name|path>')
    .description(
      'Install an extension (development only): show what it asks for and ask, write its grant into buffcore.config.ts and the generated imports, migrate',
    )
    .option('--yes', t('places.installYes'))
    .option('--no-migrate', stepsText('extension.migrate.option'))
    .action((spec: string, options: { yes?: boolean; migrate: boolean }) => add(spec, options));
  program
    .command('remove <name>')
    .description(
      'Take an extension out (development only): its grant, imports and dependencies. Refuses while the database holds its tables',
    )
    .option('--drop-tables', 'first drop its tables with its own down migrations (its data goes)')
    .option('--no-migrate', stepsText('extension.migrate.option'))
    .action((name: string, options: { dropTables?: boolean; migrate: boolean }) =>
      remove(name, options),
    );
  program
    .command('export')
    .description(
      'Hand the product over without the packages a cloud added (.ape/added.json): drop their tables with their own down migrations, remove the list',
    )
    .action(() => exportProduct());
}
