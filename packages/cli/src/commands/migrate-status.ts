import { migrationReport } from '@buffcore/db';
import { createI18n } from '@buffcore/i18n';
import type { App } from '@buffcore/server';
import { migrationLocale } from './migrate-create-messages.ts';
import { en, es } from './migrate-status.en.ts';

const messages = createI18n({ catalogs: [{ en, es }] });

function recoveryHint(app: App): keyof typeof en {
  if (app.env.APE_ENV !== 'development') return 'migration.status.operator';
  const schema = new URL(app.env.DATABASE_URL).searchParams.get('schema');
  if (schema && schema !== 'public') return 'migration.status.manual';
  const scenarios = app
    .seedSets()
    .flatMap((set) => Object.entries(set.seeds).flatMap(([name, seed]) => (seed ? [name] : [])));
  if (scenarios.includes('minimal')) return 'migration.status.reset';
  if (scenarios.length) return 'migration.status.scenario';
  return 'migration.status.manual';
}

export async function printMigrationStatus(app: App): Promise<void> {
  const t = messages.forLocale(migrationLocale());
  const { rows, missing } = await migrationReport(app.orm.em.fork(), app.migrationSets());
  for (const { id, applied } of rows) console.log(`${applied ? '✓' : '·'} ${id}`);
  for (const id of missing) console.log(t('migration.status.missing', { id }));
  if (missing.length) console.log(t(recoveryHint(app)));
}
