import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type CoreEnv, coreEnvSchema, defineEnv, type ProductConfig } from '@buffcore/config';
import { type App, type Composition, createApp } from '@buffcore/server';

/** Where the product lives: the folder with `buffcore.config.ts`. In the BuffCore repository, the playground. */
export function findRoot(from = process.cwd()): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, 'buffcore.config.ts'))) return dir;
    const playground = join(dir, 'apps', 'playground');
    if (existsSync(join(playground, 'buffcore.config.ts'))) return playground;
    const parent = dirname(dir);
    if (parent === dir)
      throw new Error('No buffcore.config.ts here or above. Run ape inside a product.');
    dir = parent;
  }
}

/** The product's composition: `src/app.ts` (the playground) or `apps/api/src/app.ts` (a product). */
export async function loadComposition(root = findRoot()): Promise<Composition> {
  const entry = [join(root, 'src', 'app.ts'), join(root, 'apps', 'api', 'src', 'app.ts')].find(
    (p) => existsSync(p),
  );
  if (!entry)
    throw new Error(`No composition found in ${root} (src/app.ts or apps/api/src/app.ts)`);
  return (await import(pathToFileURL(entry).href)).default as Composition;
}

export async function loadProduct(root = findRoot()): Promise<ProductConfig> {
  return (await import(pathToFileURL(join(root, 'buffcore.config.ts')).href))
    .default as ProductConfig;
}

/** The product's `.env` into the environment, if there is one (what the shell sets wins). */
export function loadEnvFile(root = findRoot()): void {
  const file = join(root, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

const devEnvSchema = coreEnvSchema.safeExtend({
  APE_API_URL: coreEnvSchema.shape.APE_API_URL.default('http://127.0.0.1:4300'),
  APE_ADMIN_URL: coreEnvSchema.shape.APE_ADMIN_URL.default('http://127.0.0.1:4301'),
  APE_APP_URL: coreEnvSchema.shape.APE_APP_URL.default('http://127.0.0.1:4302'),
});

/** The product's `.env` if there is one, then the environment, validated. */
export function loadEnv(root = findRoot()): CoreEnv {
  loadEnvFile(root);
  const development = (process.env.APE_ENV ?? 'development') === 'development';
  return defineEnv(development ? devEnvSchema : coreEnvSchema);
}

/** Pass the resolved development addresses to children that read their own environment. */
export function devAddresses({ APE_ENV, APE_API_URL, APE_ADMIN_URL, APE_APP_URL }: CoreEnv) {
  return APE_ENV === 'development' ? { APE_API_URL, APE_ADMIN_URL, APE_APP_URL } : {};
}

/** The admin or app package, in the playground's layout or a product's. */
export const uiFolder = (root: string, name: 'admin' | 'app') =>
  [join(root, name), join(root, 'apps', name)].find((dir) => existsSync(join(dir, 'package.json')));

/** The port a development address names (`APE_ADMIN_URL=http://localhost:4301` is 4301). */
function portOf(name: string, address: string): number {
  const port = Number(new URL(address).port);
  if (!port)
    throw new Error(`${name} must name a port, e.g. http://localhost:4301 (it is ${address})`);
  return port;
}

/**
 * The ports one checkout's API, admin console and web app listen on: the API's from
 * `APE_API_PORT`, the others from the ports in `APE_ADMIN_URL` and `APE_APP_URL`. A second
 * checkout sets its own block in `.env` (or the shell) and runs beside the first.
 */
export function devPorts(env: Pick<CoreEnv, 'APE_API_PORT' | 'APE_ADMIN_URL' | 'APE_APP_URL'>): {
  api: number;
  admin: number;
  app: number;
} {
  return {
    api: env.APE_API_PORT,
    admin: portOf('APE_ADMIN_URL', env.APE_ADMIN_URL),
    app: portOf('APE_APP_URL', env.APE_APP_URL),
  };
}

/**
 * The product's environment, then its composition: a composition may read `process.env` as it
 * loads (a module composed only in development), so `.env` is loaded first, as `tsx --env-file`
 * does for the processes `ape dev` starts.
 */
export async function loadProject(
  root = findRoot(),
): Promise<{ env: CoreEnv; composition: Composition }> {
  const env = loadEnv(root);
  return { env, composition: await loadComposition(root) };
}

/** A composed app for commands (migrate, seed, mcp): no HTTP server. */
export async function openApp(root = findRoot()): Promise<App> {
  const { env, composition } = await loadProject(root);
  return createApp({ ...composition, env });
}

/** Refuse to run outside development. */
export function developmentOnly(env: CoreEnv, command: string): void {
  if (env.APE_ENV !== 'development' && env.APE_ENV !== 'test') {
    throw new Error(`ape ${command} runs only in development (APE_ENV is ${env.APE_ENV})`);
  }
}
