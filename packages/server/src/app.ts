import { type CoreEnv, type ProductConfig, productionSetup } from '@buffcore/config';
import {
  createOrm,
  type MigrationSet,
  type MikroORM,
  type SeedSet,
  setEncryptionKey,
  uuidv7,
} from '@buffcore/db';
import { type Catalog, createI18n, type Translator } from '@buffcore/i18n';
import { coreCatalog } from '@buffcore/i18n/core';
import { Redis } from 'ioredis';
import { type Logger, pino } from 'pino';
import { ACTOR_KINDS_REGISTRY, type ActorKindDef } from './actor-kinds.ts';
import { type ResolvedComposition, resolveComposition } from './composition.ts';
import { createHttp, type HttpClient } from './http.ts';
import { kernelMigrations } from './jobs-table.ts';
import { defaultKeyPrefix } from './key-prefix.ts';
import type { OutgoingMail } from './mail.ts';
import type { Actor, Ctx, Hooks, ModuleManifest } from './module.ts';
import { answerAll, answerFirst, entriesOf } from './registry.ts';
import type { ResolveSecret } from './services.ts';
import { currentFlowContext, markSystemContext } from './system-context.ts';

export { BUFFCORE_VERSION } from './version.ts';

const SYSTEM: Actor = { kind: 'system', id: 'system' };

/**
 * Headers that carry secrets (sessions, the preview's token, a package's grant, an API key):
 * never in logs, whichever packages are composed.
 */
export const LOG_REDACT = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers["x-ape-preview"]',
    'req.headers["x-ape-device"]',
    'req.headers["x-api-key"]',
    'res.headers["set-cookie"]',
  ],
  censor: '[redacted]',
};

/** `LOG_REDACT`, plus the header each actor kind a package added carries its credential in. */
export function logRedact(composition: Pick<ResolvedComposition, 'registries'>) {
  const kinds = (composition.registries.get(ACTOR_KINDS_REGISTRY) ?? new Map()) as ReadonlyMap<
    string,
    ActorKindDef
  >;
  const headers = [...kinds.values()].flatMap((kind) =>
    kind.header ? [`req.headers["${kind.header.toLowerCase()}"]`] : [],
  );
  return { ...LOG_REDACT, paths: [...new Set([...LOG_REDACT.paths, ...headers])] };
}

export interface AppOptions {
  product: ProductConfig;
  env: CoreEnv;
  /** BuffCore's modules first, then the product's. */
  modules: readonly ModuleManifest[];
  /** What the product sets for its packages, by key: checked against each one's `settings` at start. */
  settings?: Readonly<Record<string, unknown>>;
  /** Extra string catalogs, e.g. the product's overrides of core strings. */
  catalogs?: readonly Catalog[];
  /** The outbound HTTP helper; tests pass `fakeHttp()`. */
  http?: HttpClient;
  logger?: Logger;
  resolveSecret?: ResolveSecret;
  /**
   * What every Redis key and channel starts with: else `APE_REDIS_PREFIX`, else the product name,
   * and the database off the default one (`defaultKeyPrefix`).
   */
  keyPrefix?: string;
}

type HookArgs<K extends keyof Hooks> = Parameters<Hooks[K]>;
type HookResult<K extends keyof Hooks> = Awaited<ReturnType<Hooks[K]>>;

/** A composed app: the modules that are on, sharing one database, Redis, translator and logger. */
export interface App {
  name: string;
  product: ProductConfig;
  env: CoreEnv;
  /** The packages in composition order (`resolveComposition`). */
  modules: readonly ModuleManifest[];
  /** The composition checked and indexed at start: routes, jobs, events, registries, settings. */
  composition: ResolvedComposition;
  orm: MikroORM;
  redis: Redis;
  i18n: Translator;
  http: HttpClient;
  log: Logger;
  resolveSecret?: ResolveSecret;
  keyPrefix: string;
  /** Emails sent in tests, newest last. */
  outbox: OutgoingMail[];
  hooks: {
    /** Call every module's implementation, in module order. */
    call<K extends keyof Hooks>(name: K, ...args: HookArgs<K>): Promise<HookResult<K>[]>;
    /** The first non-empty answer. */
    first<K extends keyof Hooks>(name: K, ...args: HookArgs<K>): Promise<HookResult<K> | null>;
  };
  migrationSets(): MigrationSet[];
  seedSets(): SeedSet[];
  /** A context for server work, defaulting to the system actor. In a flow it inherits the step. */
  ctx(options?: { actor?: Actor | null; locale?: string; requestId?: string }): Ctx;
  close(): Promise<void>;
}

export async function createApp(options: AppOptions): Promise<App> {
  const { product, env } = options;
  const composition = resolveComposition(options);
  const { modules } = composition;
  setEncryptionKey(env.APE_ENCRYPTION_KEY);

  const log =
    options.logger ??
    pino({
      level: env.APE_ENV === 'test' ? 'fatal' : env.APE_LOG_LEVEL,
      base: { app: product.name, release: env.APE_RELEASE },
      redact: logRedact(composition),
    });
  const orm = await createOrm({
    url: env.DATABASE_URL,
    entities: modules.flatMap((m) => m.entities ?? []) as never,
    // Each test file has its own app; with many running at once, Postgres's connections run out.
    poolMax: env.APE_ENV === 'test' ? 3 : undefined,
  });
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
  const i18n = createI18n({
    catalogs: [
      coreCatalog,
      ...modules.flatMap((m) => (m.catalog ? [m.catalog] : [])),
      ...(options.catalogs ?? []),
    ],
    pseudo: !productionSetup(env.APE_ENV),
    locale: product.locales[0] ?? 'en',
  });

  const app: App = {
    name: product.name,
    product,
    env,
    modules,
    composition,
    orm,
    redis,
    i18n,
    http: options.http ?? createHttp(log),
    log,
    ...(options.resolveSecret ? { resolveSecret: options.resolveSecret } : {}),
    keyPrefix: options.keyPrefix ?? env.APE_REDIS_PREFIX ?? defaultKeyPrefix(product.name, env),
    outbox: [],
    // The kernel's own hook points; a package's are called through its handle.
    hooks: {
      call: async (name, ...args) =>
        (await answerAll(entriesOf(app, name).values(), args)) as never,
      first: async (name, ...args) =>
        (await answerFirst(entriesOf(app, name).values(), args)) as never,
    },
    // The kernel's own (the job queue) first, then each package's in composition order.
    migrationSets: () => [
      { module: 'kernel', scope: 'buffcore', migrations: kernelMigrations },
      ...modules
        .filter((m) => m.migrations?.length)
        .map((m) => {
          const owner = composition.extensions.get(m.key)?.package;
          return {
            module: m.key,
            scope: m.scope ?? 'buffcore',
            ...(owner ? { package: owner } : {}),
            migrations: m.migrations ?? [],
          };
        }),
    ],
    seedSets: () =>
      modules.filter((m) => m.seeds).map((m) => ({ module: m.key, seeds: m.seeds ?? {} })),
    ctx: ({ actor = SYSTEM, locale, requestId = uuidv7() } = {}) => {
      const flow = currentFlowContext();
      if (flow) return { ...flow };
      const lang = locale ?? actor?.locale ?? product.locales[0] ?? 'en';
      return markSystemContext({
        requestId,
        actor,
        locale: lang,
        t: i18n.forLocale(lang),
        em: orm.em.fork(),
        log: log.child({ requestId }),
        app,
      });
    },
    async close() {
      await orm.close();
      redis.disconnect();
    },
  };
  return app;
}
