import { productionSetup } from '@buffcore/config';
import { migrateDown, migrateUp, runSeeds } from '@buffcore/db';
import { ensureBucket } from '@buffcore/storage';
import { developmentOnly, openApp } from '../project.ts';
import { printMigrationStatus } from './migrate-status.ts';

/** `down` reverts the last migration; with `all`, every one, newest first (CI's up, down, up). */
export async function migrate(
  direction: 'up' | 'down' | 'status',
  options: { all?: boolean } = {},
): Promise<void> {
  const app = await openApp();
  try {
    if (direction === 'status') return await printMigrationStatus(app);
    const em = app.orm.em.fork();
    if (direction === 'up') {
      const applied = await migrateUp(em, app.migrationSets());
      console.log(applied.length ? `Applied:\n  ${applied.join('\n  ')}` : 'Up to date.');
      // A fresh development stack has no bucket yet; production's is made with the server.
      if (!productionSetup(app.env.APE_ENV) && app.env.APE_S3_ENDPOINT) await ensureBucket(app.env);
    } else {
      developmentOnly(app.env, 'migrate down');
      const reverted: string[] = [];
      for (let id = await migrateDown(em, app.migrationSets()); id; ) {
        reverted.push(id);
        id = options.all ? await migrateDown(em, app.migrationSets()) : undefined;
      }
      console.log(reverted.length ? `Reverted:\n  ${reverted.join('\n  ')}` : 'Nothing to revert.');
    }
  } finally {
    await app.close();
  }
}

export async function seed(scenario: string, options: { reset?: boolean }): Promise<void> {
  const app = await openApp();
  try {
    // Sample data: in development, and on staging (production's setup, with sample data).
    if (options.reset || app.env.APE_ENV !== 'staging')
      developmentOnly(app.env, options.reset ? 'seed --reset' : 'seed');
    const em = app.orm.em.fork();
    if (options.reset) {
      await em.execute('drop schema public cascade; create schema public;');
      await migrateUp(em, app.migrationSets());
    }
    const modules = await runSeeds(em, scenario, app.seedSets(), app);
    console.log(`Seeded "${scenario}": ${modules.join(', ')}`);
  } finally {
    await app.close();
  }
}
