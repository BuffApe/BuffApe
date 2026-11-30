import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createMigrationFile, describeMigrationSchema } from '@buffcore/db';
import type { Composition } from '@buffcore/server';
import { findRoot, loadComposition, loadEnv } from '../project.ts';
import { extensionDirs, moduleFiles, relPath, repoRootOf } from './inventory-files.ts';
import {
  databaseUnavailable,
  MigrationCreateError,
  migrationLocale,
  migrationT,
} from './migrate-create-messages.ts';
import {
  migrationAnswer,
  migrationModule,
  migrationName,
  migrationRoute,
  migrationTurnEnv,
  turnProof,
} from './migrate-create-protocol.ts';

/** Product and BuffCore modules have fixed folders. An extension keeps migrations by its manifest. */
async function moduleDir(root: string, key: string, composition: Composition): Promise<string> {
  const dirs = [
    join(root, 'src/modules', key),
    join(root, 'apps/api/src/modules', key),
    join(root, '../../packages/modules/src', key),
  ];
  const dir = dirs.find((candidate) => existsSync(join(candidate, 'manifest.ts')));
  if (dir) return dir;
  const extension = (await moduleFiles(extensionDirs(root, composition.product.extensions))).get(
    key,
  );
  if (extension) return dirname(extension);
  throw new MigrationCreateError('migration.create.module');
}

async function migrationInput(root: string, key: string) {
  const composition = await loadComposition(root);
  const manifest = composition.modules.find((module) => module.key === key);
  if (!manifest) throw new MigrationCreateError('migration.create.module');
  return {
    module: key,
    entities: (manifest.entities ?? []) as never,
    migrations: manifest.migrations ?? [],
    dir: join(await moduleDir(root, key, composition), 'migrations'),
  };
}

async function requestTurnMigration(proof: string, root: string, key: string, name: string) {
  const [, port, token, mode] = turnProof.exec(proof) ?? [];
  if (!port || Number(port) > 65535 || !token || !mode)
    throw new MigrationCreateError('migration.create.turn');
  // Composition can select modules by mode. The launch supplies only this public choice.
  process.env.APE_ENV = mode;
  const input = await migrationInput(root, key);
  const target = await describeMigrationSchema(input.entities);
  const request = {
    root,
    module: key,
    name,
    dir: relPath(repoRootOf(root), input.dir),
    migrations: input.migrations,
    target,
    locale: migrationLocale(),
  };
  const response = await fetch(`http://127.0.0.1:${port}${migrationRoute}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(request),
    redirect: 'error',
    signal: AbortSignal.timeout(75_000),
  }).catch(() => {
    throw new MigrationCreateError('migration.create.unreachable');
  });
  const { sentence } = migrationAnswer.parse(await response.json());
  return { ok: response.ok, sentence };
}

async function connectedMigration(root: string, key: string, name: string) {
  const env = loadEnv(root);
  if (env.APE_ENV !== 'development' && env.APE_ENV !== 'test')
    throw new MigrationCreateError('migration.create.development');
  const input = await migrationInput(root, key);
  const file = await createMigrationFile({ ...input, name, adminUrl: env.DATABASE_URL });
  return file
    ? migrationT('migration.create.wrote', { file })
    : migrationT('migration.create.unchanged');
}

export async function migrationCreate(key: string, name: string): Promise<void> {
  if (!migrationName.safeParse(name).success)
    throw new MigrationCreateError('migration.create.name');
  if (!migrationModule.safeParse(key).success)
    throw new MigrationCreateError('migration.create.module');
  const proof = process.env[migrationTurnEnv];
  const root = findRoot();
  if (proof !== undefined) {
    // Turn mode never loads dotenv, including after a refusal or a disconnected Studio.
    const { ok, sentence } = await requestTurnMigration(proof, root, key, name).catch((error) => {
      if (error instanceof MigrationCreateError) throw error;
      throw new MigrationCreateError('migration.create.failed');
    });
    if (!ok) throw new Error(sentence);
    console.log(sentence);
    return;
  }
  try {
    console.log(await connectedMigration(root, key, name));
  } catch (error) {
    if (databaseUnavailable(error)) throw new MigrationCreateError('migration.create.noDatabase');
    throw error;
  }
}
