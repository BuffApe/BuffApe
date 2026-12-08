import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { coreEnvSchema, defineEnv, defineProduct, type ProductConfig } from '@buffcore/config';
import { migrateUp } from '@buffcore/db';
import { createTestDatabase, testService } from '@buffcore/db/testing';
import type { Catalog } from '@buffcore/i18n';
import type { FastifyInstance } from 'fastify';
import { type App, BUFFCORE_VERSION, createApp } from './app.ts';
import { fakeHttp, type HttpClient } from './http.ts';
import { runNext } from './job-run.ts';
import { JOBS } from './jobs-table.ts';
import type { Actor, ModuleManifest } from './module.ts';
import { createServer } from './server.ts';
import { TEST_ACTOR_HEADER } from './test-actor.ts';
import { clearTestRedis, trackTestRedis } from './testing-redis.ts';

export { clearTestRedis, testRedisKeys, trackTestRedis } from './testing-redis.ts';
export { signSvix } from './webhooks.ts';

/** The headers that make a request come from `actor` (read only when APE_ENV is `test`). */
export const actAs = (actor: Actor): Record<string, string> => ({
  [TEST_ACTOR_HEADER]: JSON.stringify(actor),
});

/**
 * The `.env` of the repository `from` is in (the folder with pnpm-workspace.yaml, as the CLI
 * finds it), or nothing when there is none: a product's tests reach its own Postgres and Redis.
 */
export function productEnv(from = process.cwd()): Record<string, string> {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      const file = join(dir, '.env');
      return existsSync(file)
        ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>)
        : {};
    }
    if (dirname(dir) === dir) return {};
  }
}

/**
 * Environment for tests: the repository's services, fixed throwaway secrets, AI fixtures.
 */
export function testEnv(overrides: Record<string, string> = {}) {
  const address = (key: string) => overrides[key] ?? testService(key);
  const prefix = address('APE_REDIS_PREFIX');
  return defineEnv(coreEnvSchema, {
    APE_ENV: 'test',
    DATABASE_URL: address('DATABASE_URL'),
    REDIS_URL: address('REDIS_URL'),
    ...(prefix ? { APE_REDIS_PREFIX: prefix } : {}),
    APE_S3_ENDPOINT: address('APE_S3_ENDPOINT'),
    APE_S3_ACCESS_KEY: address('APE_S3_ACCESS_KEY'),
    APE_S3_SECRET_KEY: address('APE_S3_SECRET_KEY'),
    APE_S3_BUCKET: address('APE_S3_BUCKET'),
    APE_AUTH_SECRET: 'test-only-auth-secret-0123456789abcdef',
    APE_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    APE_AI_MODE: 'fixture',
    ...overrides,
  });
}

export interface TestApp {
  app: App;
  server: FastifyInstance;
  close(): Promise<void>;
}

interface TestAppOptions {
  modules: readonly ModuleManifest[];
  product?: Partial<ProductConfig>;
  settings?: Readonly<Record<string, unknown>>;
  catalogs?: readonly Catalog[];
  http?: HttpClient;
  env?: Record<string, string>;
  /**
   * Ends what a module opened beside the app (the sign-in library's own connections), before the
   * app closes and the database drops; after a start that fails part way too.
   */
  close?: (app: App) => Promise<void>;
}

/** Attempt every cleanup step, even when an earlier one fails. */
async function closeTestApp(
  app: App | undefined,
  server: FastifyInstance | undefined,
  drop: () => Promise<void>,
  closeMore?: (app: App) => Promise<void>,
): Promise<void> {
  try {
    await server?.close();
  } finally {
    try {
      if (app) await closeMore?.(app);
    } finally {
      await closeRest(app, drop);
    }
  }
}

async function closeRest(app: App | undefined, drop: () => Promise<void>): Promise<void> {
  try {
    if (app) await clearTestRedis(app.redis);
  } finally {
    try {
      await app?.close();
    } finally {
      try {
        app?.redis.disconnect();
      } finally {
        await drop();
      }
    }
  }
}

/**
 * A whole app on its own throwaway database, migrated, with Redis keys under a random prefix
 * beneath the product's `APE_REDIS_PREFIX`, and the fake outbound HTTP helper. Tests use
 * `server.inject()`, acting through `actAs`. A product's tests use `createProductTestApp`
 * (`@buffcore/modules/testing`), which seeds too.
 */
export async function createTestApp(options: TestAppOptions): Promise<TestApp> {
  const env = testEnv(options.env);
  const keyPrefix = `${env.APE_REDIS_PREFIX ?? ''}test:${randomBytes(4).toString('hex')}:`;
  const product = defineProduct({
    name: 'test',
    buffcore: BUFFCORE_VERSION,
    platforms: ['web'],
    locales: ['en', 'es'],
    features: [],
    ...options.product,
  });
  const db = await createTestDatabase(env.DATABASE_URL);
  let app: App | undefined;
  let server: FastifyInstance | undefined;
  try {
    app = await createApp({
      product,
      env: { ...env, DATABASE_URL: db.url, APE_REDIS_PREFIX: keyPrefix },
      modules: options.modules,
      ...(options.settings ? { settings: options.settings } : {}),
      ...(options.catalogs ? { catalogs: options.catalogs } : {}),
      http: options.http ?? fakeHttp(),
    });
    trackTestRedis(app.redis, app.keyPrefix);
    await migrateUp(app.orm.em.fork(), app.migrationSets());
    server = await createServer(app);
    await server.ready();
    return { app, server, close: () => closeTestApp(app, server, db.drop, options.close) };
  } catch (error) {
    await closeTestApp(app, server, db.drop, options.close).catch(() => undefined);
    throw error;
  }
}

/**
 * Another API instance of a test app, as a host runs several: the same database and Redis keys,
 * its own process state and server. Pass the same modules; close it before the first.
 */
export async function anotherInstance(
  first: TestApp,
  modules: readonly ModuleManifest[],
): Promise<TestApp> {
  const { product, env, http, keyPrefix } = first.app;
  const app = await createApp({ product, env, modules, http, keyPrefix });
  trackTestRedis(app.redis, keyPrefix, first.app.redis);
  const server = await createServer(app);
  await server.ready();
  return {
    app,
    server,
    async close() {
      await server.close();
      await app.close();
    },
  };
}

/**
 * Run every ready job as the worker would, one at a time, including jobs those jobs queue, and
 * return when none is ready (delayed jobs, and a failed job's next try, wait for their time).
 * Rejects with the first job's error if any failed.
 */
export async function drainJobs(app: App, { timeoutMs = 10_000 } = {}): Promise<void> {
  const failures: Error[] = [];
  const until = Date.now() + timeoutMs;
  for (let result = await runNext(app); result; result = await runNext(app)) {
    if (result.failed) failures.push(result.failed);
    if (Date.now() > until) throw new Error(`Jobs still queued after ${timeoutMs} ms`);
  }
  if (failures[0]) throw failures[0];
}

/** A job in the queue, as a test reads it: waiting (with when it may run) or dead. */
export interface QueuedJob {
  id: string;
  name: string;
  key: string | null;
  payload: unknown;
  state: 'waiting' | 'dead';
  attempts: number;
  runAt: Date;
  lastError: string | null;
}

/** The jobs in the queue, oldest first, or those of one name. */
export async function queuedJobs(app: App, name?: string): Promise<QueuedJob[]> {
  const rows = await app.orm.em
    .fork()
    .execute<
      (Omit<QueuedJob, 'runAt' | 'lastError'> & { run_at: Date; last_error: string | null })[]
    >(
      `select id, name, key, payload, state, attempts, run_at, last_error from ${JOBS}
     where ?::text is null or name = ? order by id`,
      [name ?? null, name ?? null],
    );
  return rows.map(({ run_at, last_error, ...row }) => ({
    ...row,
    runAt: new Date(run_at),
    lastError: last_error,
  }));
}
