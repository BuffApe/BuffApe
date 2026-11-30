/** Development helper until `ape migrate create`: pnpm migration <module> <name> */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMigrationFile } from '@buffcore/db';
import type { ModuleManifest } from '@buffcore/server';

const [moduleKey, name] = process.argv.slice(2);
if (!moduleKey || !name) throw new Error('Usage: pnpm migration <module> <name>');
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', moduleKey);
const manifest = (await import(`../src/${moduleKey}/manifest.ts`)).default as ModuleManifest;
const file = await createMigrationFile({
  module: manifest.key,
  entities: (manifest.entities ?? []) as never,
  migrations: manifest.migrations ?? [],
  dir: join(src, 'migrations'),
  name,
});
console.log(
  file
    ? `Wrote ${file}. Add it to migrations/index.ts, review up and down, then run the tests.`
    : 'No changes.',
);
