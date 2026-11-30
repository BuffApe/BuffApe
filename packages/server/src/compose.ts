import type { CoreEnv, ProductConfig } from '@buffcore/config';
import type { Catalog } from '@buffcore/i18n';
import type { FastifyInstance } from 'fastify';
import { type App, createApp } from './app.ts';
import { startEveryMinute } from './every-minute.ts';
import { startHeartbeat } from './heartbeat.ts';
import type { ModuleManifest } from './module.ts';
import { createServer } from './server.ts';
import type { ResolveSecret } from './services.ts';

/**
 * A product's composition: its config, its modules (BuffCore's first), what it sets for them and
 * extra string catalogs. No side effects; `resolveComposition` checks it at start.
 */
export interface Composition {
  product: ProductConfig;
  modules: readonly ModuleManifest[];
  /** Settings by module key, each checked against that module's `settings` schema at start. */
  settings?: Readonly<Record<string, unknown>>;
  catalogs?: readonly Catalog[];
  /** The host's resolver, forwarded to both API and worker Apps. */
  resolveSecret?: ResolveSecret;
}

export function defineApp(composition: Composition): Composition {
  return composition;
}

/**
 * A process never listens with `APE_ENV=test`: it reads the test actor header (`test-actor.ts`),
 * which says who is acting. Tests use `createTestApp`, which never comes through here.
 */
export function refuseTestEnv(env: Pick<CoreEnv, 'APE_ENV'>): void {
  if (env.APE_ENV !== 'test') return;
  throw new Error(
    'APE_ENV is test, which lets any request say who it acts as: a server never runs with it. Use development, staging or production.',
  );
}

/**
 * Start one of the image's processes: install process-level error capture, listen on `port` (on
 * APE_HOST), serving `serves` (every module's routes by default), and shut down cleanly on SIGINT
 * and SIGTERM, calling `onStop` before the app closes. It beats as `name` for Operations › Status
 * (`heartbeat.ts`): `api` when it serves every module; a side service passes the name it has in
 * `processes`, or it doesn't beat and shows Unknown. Serving every module, it also calls
 * `server.everyMinute` (`every-minute.ts`).
 */
export async function startServer(
  composition: Composition,
  env: CoreEnv,
  options: {
    port: number;
    serves?: readonly ModuleManifest[];
    onStop?: () => Promise<void>;
    name?: string;
  },
): Promise<{ app: App; server: FastifyInstance }> {
  refuseTestEnv(env);
  const app = await createApp({ ...composition, env });
  const report = (source: 'process') => (error: unknown) => {
    app.log.error({ error: { message: String(error) } }, 'process error');
    void app.hooks
      .call('server.onError', error, { source, release: env.APE_RELEASE }, app)
      .catch(() => undefined);
  };
  process.on('uncaughtException', report('process'));
  process.on('unhandledRejection', report('process'));
  const server = await createServer(app, options.serves ? { serves: options.serves } : {});
  await server.listen({ port: options.port, host: env.APE_HOST });
  const name = options.name ?? (options.serves ? undefined : 'api');
  const heartbeat = name ? startHeartbeat(app, name) : undefined;
  const minute = options.serves ? undefined : startEveryMinute(app);
  const stop = async () => {
    await server.close();
    await minute?.stop();
    await heartbeat?.stop();
    await options.onStop?.();
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return { app, server };
}

/** Start the API: every module's routes on APE_API_PORT. */
export function startApi(
  composition: Composition,
  env: CoreEnv,
): Promise<{ app: App; server: FastifyInstance }> {
  return startServer(composition, env, { port: env.APE_API_PORT });
}
