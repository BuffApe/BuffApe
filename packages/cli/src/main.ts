import { MigrationClash } from '@buffcore/db';
import { Command } from 'commander';
import { addAgentsCommand } from './commands/agents/index.ts';
import { backup, backupList, backupRestore, backupTest } from './commands/backup.ts';
import { migrationT } from './commands/backup-migrations.ts';
import { addBuildCommand } from './commands/build/index.ts';
import { addChangeCommand } from './commands/change.ts';
import { addCheckCommand } from './commands/check.ts';
import { addUpdateNotice } from './commands/command-notice.ts';
import { addCommunityCommands } from './commands/community.ts';
import { addConsentGuard } from './commands/consent-guard.ts';
import { coverage } from './commands/coverage.ts';
import { create } from './commands/create.ts';
import { t as startT } from './commands/create-steps.ts';
import { migrate, seed } from './commands/db.ts';
import { addDesignCommand } from './commands/design/index.ts';
import { dev } from './commands/dev.ts';
import { addCatalogCommands } from './commands/extension/catalog-commands.ts';
import { addExtensionCommands } from './commands/extension/index.ts';
import { migrationClashMessage, requireTerminal } from './commands/extension/steps.ts';
import { disable, enable } from './commands/features.ts';
import { i18n } from './commands/i18n.ts';
import { addText, i18nAdd } from './commands/i18n-add.ts';
import { i18nMissing } from './commands/i18n-missing.ts';
import { i18nPull, i18nTranslate } from './commands/i18n-translate.ts';
import { addIntakeCommands } from './commands/intake.ts';
import { generateIntlLocales, intlLocalesText } from './commands/intl-locales.ts';
import { printManifest } from './commands/inventory.ts';
import { addJobsCommand } from './commands/jobs.ts';
import { link, unlink } from './commands/link.ts';
import { lint } from './commands/lint.ts';
import { mcp } from './commands/mcp.ts';
import { addMigrateCheckCommands } from './commands/migrate-check.ts';
import { migrationCreate } from './commands/migrate-create.ts';
import { migrationT as migrationCreateT } from './commands/migrate-create-messages.ts';
import { type OwnerOptions, ownerAdd } from './commands/owner.ts';
import { checkPhonePeers } from './commands/phone-peers.ts';
import { addPlanCommand } from './commands/plan-sources/index.ts';
import { type PlatformOptions, platformCommand } from './commands/platforms.ts';
import { t as platformT } from './commands/platforms-list.ts';
import { addPrototypeCommand } from './commands/prototype/index.ts';
import { addPublishCommands } from './commands/publish-check.ts';
import { reviewDecide, reviewList } from './commands/review.ts';
import { addServerCommands } from './commands/server/index.ts';
import { addServicesCommand } from './commands/services/index.ts';
import { size } from './commands/size.ts';
import { stop } from './commands/stop.ts';
import { addTurnCommand } from './commands/turn.ts';
import { addUiCommand } from './commands/ui/index.ts';
import { updateT } from './commands/update-notice.ts';
import { upgradeT } from './commands/upgrade.ts';
import { upgradeCommand } from './commands/upgrade-check.ts';
import { addUploadsCommand } from './commands/uploads-orphans.ts';
import { addWhoCommand } from './commands/who.ts';
import { addWorktreesCommand } from './commands/worktrees-command.ts';
import { BUFFCORE_RELEASE } from './version.ts';

const program = new Command('ape')
  .description('Build and run a product on BuffCore.')
  .version(BUFFCORE_RELEASE);

addUpdateNotice(program);
addConsentGuard(program);
program.hook('preAction', (_command, action) => {
  if (action.parent === program && action.name() === 'add' && !action.opts().yes)
    requireTerminal('--yes');
});

program
  .command('create <name>')
  .description('A new product repository composed from BuffCore')
  .option('--here', 'add BuffCore to the repository in this folder (existing files are kept)')
  .option('--block <digits>', 'the port block, e.g. 44 for 4400–4499', '44')
  .option('--example', 'add the reference module (tasks), wired into the API, admin and app')
  .option('--extension', startT('create.extensionFlag'))
  .option('--standalone', startT('create.standaloneFlag'))
  .option('--platforms <list>', startT('create.platformsFlag'), 'web,ios,android')
  .option('--json', startT('create.jsonFlag'))
  .action(create);

program
  .command('dev')
  .description(
    'Docker services (none with APE_DEV_SERVICES=external), then the API, admin console and web app with hot reload, on the ports in .env',
  )
  .action(dev);

program
  .command('stop')
  .description("Stop this checkout's API, admin console and web app, however they were started")
  .action(stop);
program
  .command('size')
  .description('Fail when a source file passes the file-size limit (AGENTS.md)')
  .action(() => size());
program
  .command('lint')
  .description(
    'The repository checks in one process: size, design check, boundaries, secrets, skills, agents check',
  )
  .action(async () => {
    await lint();
  });
addCheckCommand(program);
program.commands.find((command) => command.name() === 'check')?.action(checkPhonePeers);
program
  .command('coverage')
  .description('Test coverage of each package from its last test run, one line per package')
  .action(() => coverage());

const db = program.command('migrate').description('Apply migrations (BuffCore’s first)');
db.command('up', { isDefault: true })
  .description('Apply pending migrations')
  .action(() => migrate('up'));
db.command('down')
  .description('Revert the last migration (development only)')
  .option('--all', 'revert every migration, newest first')
  .action((options: { all?: boolean }) => migrate('down', options));
db.command('status')
  .description('Which migrations are applied')
  .action(() => migrate('status'));
db.command('create <module> <name>')
  .description(migrationCreateT('migration.create.description'))
  .action(migrationCreate);
addMigrateCheckCommands(db);

program
  .command('seed [scenario]')
  .description('Load a named seed scenario (development and staging)')
  .option('--reset', 'drop everything, migrate, then seed')
  .action((scenario: string | undefined, options: { reset?: boolean }) =>
    seed(scenario ?? 'minimal', options),
  );

const backups = program
  .command('backup')
  .description('Back up the database, encrypted, to the bucket; test, list or restore the backups');
backups
  .command('run', { isDefault: true })
  .description(
    'Dump, encrypt under APE_BACKUP_KEY, store under backups/, remove those over 30 days',
  )
  .action(backup);
backups
  .command('test')
  .description(
    'Restore the newest backup into a scratch database, compare row counts and files, drop it',
  )
  .option('--json', 'one line of JSON for tools; exit code 1 when the test fails')
  .option('--migrations', migrationT('backupMigrations.flag'))
  .action((options: { json?: boolean; migrations?: boolean }) => backupTest(options));
backups
  .command('list')
  .description('The backups in the bucket, newest first: when stored, size and object')
  .action(backupList);
backups
  .command('restore')
  .description(
    'Restore the newest backup (or --object) into a new database, compare row counts, and leave it to switch to',
  )
  .requiredOption('--into <name>', 'the new database: a plain name no database has yet')
  .option('--object <key>', 'the backup to restore, as ape backup list shows it')
  .action(backupRestore);

addServerCommands(program);
addIntakeCommands(program);
addPublishCommands(program);

program
  .command('owner')
  .description('Owners')
  .command('add <email>')
  .description(
    'Make an Owner (on a production server, the first one); asks for their password, never takes it as an argument',
  )
  .option('--name <name>', 'their name in the console (default: the address before the @)')
  .option('--another', 'add one although an Owner exists')
  .option('--password-stdin', startT('create.passwordStdinFlag'))
  .action((email: string, options: OwnerOptions) => ownerAdd(email, options));

program
  .command('manifest')
  .description(
    'Print the app inventory: modules (routes, events, AI purposes, jobs, hooks, kinds, roles, seeds), roles and screens, with where each is defined (only what is on)',
  )
  .option('--json', 'as JSON, for tools and agents')
  .action(printManifest);

addChangeCommand(program);
addBuildCommand(program);
addDesignCommand(program);
addUiCommand(program);
addWhoCommand(program);
addPlanCommand(program);
addExtensionCommands(program);
addCatalogCommands(program);
addServicesCommand(program);
addAgentsCommand(program);
addTurnCommand(program);
addWorktreesCommand(program);

const lang = program.command('i18n').description('Translations');
lang
  .command('check')
  .description('Missing keys and broken placeholders in each offered language')
  .action(() => i18n('check'));
lang
  .command('missing')
  .description(
    'Strings each language lacks (they read in English) and broken ones; writes nothing, fails only on broken',
  )
  .option('--list', 'List each missing key')
  .action(i18nMissing);
lang
  .command('extract')
  .description('Keys used in code that no catalog defines')
  .action(() => i18n('extract'));
lang
  .command('generate')
  .description(intlLocalesText('intlLocales.generate'))
  .action(generateIntlLocales);
lang.command('add <locale>').description(addText('i18nAdd.describe')).action(i18nAdd);
lang
  .command('translate <locale>')
  .description(
    "AI drafts the language's missing and changed strings; the set goes to review (development only)",
  )
  .action(i18nTranslate);
lang
  .command('pull <locale>')
  .description('Write the approved strings into the catalog files, never over one written by hand')
  .action(i18nPull);

// ios, android and web are the platforms (platforms.ts); anything else is a feature.
const isPlatformName = (name: string) => ['web', 'ios', 'android'].includes(name);
program
  .command('enable <name>')
  .description('Turn a BuffCore feature or a phone app (ios, android) on')
  .option('--id <id>', platformT('platforms.idFlag'))
  .option('--force', platformT('platforms.forceFlag'))
  .option('--json', platformT('platforms.jsonFlag'))
  .action((name: string, options: PlatformOptions) =>
    isPlatformName(name) ? platformCommand('enable', name, options) : enable(name),
  );
program
  .command('disable <name>')
  .description('Turn a BuffCore feature or a phone app (ios, android) off')
  .option('--json', platformT('platforms.jsonFlag'))
  .action((name: string, options: PlatformOptions) =>
    isPlatformName(name) ? platformCommand('disable', name, options) : disable(name),
  );
program.command('link').description("Use ../BuffCore's source; never commit").action(link);
program.command('unlink').description('Go back to the pinned BuffCore release').action(unlink);
program
  .command('upgrade')
  .description('Move the product to a BuffCore release (development only)')
  .option('--to <version>', updateT('update.toFlag'))
  .option('--check', updateT('update.checkFlag'))
  .option(
    '--notes-from <version>',
    'what an older ape upgrade runs after the install: update the unedited starter files, print the notes crossed from this release and the open changes that say pnpm verify',
  )
  .option('--json', upgradeT('upgrade.json'))
  .action(upgradeCommand);
addPrototypeCommand(program);
const review = program
  .command('review')
  .description('Sets waiting for review; in development, decide one as the coordinating agent')
  .option(
    '--json',
    'the result as JSON (here or after approve and send-back); exit 0 done, 2 could not run',
  )
  .action((flags: { json?: boolean }) => reviewList(flags));
review
  .command('approve <setId> [note]')
  .description('Approve and publish a set in review (development only, recorded as the agent)')
  .action((setId: string, note?: string) =>
    reviewDecide(setId, { action: 'approve', ...(note ? { note } : {}) }, review.opts()),
  );
review
  .command('send-back <setId> <note>')
  .description('Send a set in review back with a note (development only, recorded as the agent)')
  .action((setId: string, note: string) =>
    reviewDecide(setId, { action: 'send-back', note }, review.opts()),
  );
addJobsCommand(program);
addCommunityCommands(program);
addUploadsCommand(program);
program
  .command('mcp')
  .description('The development-only MCP server for coding agents (stdio)')
  .action(mcp);

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof MigrationClash) console.error(migrationClashMessage(error));
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = error instanceof Error && 'exitCode' in error && error.exitCode === 2 ? 2 : 1;
}
