import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Options } from '@mikro-orm/postgresql';
import { type Migration, migrateUp } from './migrations.ts';
import { createOrm, diffSql } from './orm.ts';
import { createTestDatabase } from './testing.ts';

interface MigrationInput {
  module: string;
  entities: NonNullable<Options['entities']>;
  migrations: readonly Migration[];
}

/**
 * `ape migrate create <module> <name>`: diff the module's entities against its own
 * migrations (replayed on a throwaway database) and write the next migration file.
 * Returns the file path, or undefined when nothing changed.
 */
export async function createMigrationFile(
  options: MigrationInput & {
    /** The module's `migrations/` folder. */
    dir: string;
    name: string;
    adminUrl?: string;
  },
): Promise<string | undefined> {
  const db = await createTestDatabase(options.adminUrl);
  try {
    const orm = await createOrm({ url: db.url, entities: options.entities });
    try {
      await migrateUp(orm.em.fork(), [replaySet(options)]);
      return await writeMigrationFile(options.dir, options.name, await diffSql(orm));
    } finally {
      await orm.close();
    }
  } finally {
    await db.drop();
  }
}

export function replaySet({ module, migrations }: Omit<MigrationInput, 'entities'>) {
  return { module, scope: 'buffcore' as const, migrations };
}

export async function writeMigrationFile(
  dir: string,
  name: string,
  { up, down }: { up: string; down: string },
): Promise<string | undefined> {
  if (!up.trim()) return undefined;
  await mkdir(dir, { recursive: true });
  const existing = (await readdir(dir)).filter((file) => /^\d{4}-.*\.ts$/.test(file));
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const id = `${String(existing.length + 1).padStart(4, '0')}-${slug}`;
  const path = join(dir, `${id}.ts`);
  const literal = (sql: string) =>
    `\`${sql.trim().replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${')}\``;
  await writeFile(
    path,
    `import { defineMigration } from '@buffcore/db';\n\nexport default defineMigration({\n  name: '${id}',\n  up: ${literal(up)},\n  down: ${literal(down)},\n});\n`,
    { flag: 'wx' },
  );
  return path;
}
