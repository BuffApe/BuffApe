import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import {
  type CoreEnv,
  type Hardening,
  isContainer,
  type NodeProcess,
  type ProductConfig,
  type ProductProcess,
} from '@buffcore/config';
import { devAddresses, devPorts, findRoot, loadEnv, loadProduct, uiFolder } from '../project.ts';
import { clearExpoCache } from './dev-expo-cache.ts';
import { watchDevOutput } from './dev-output.ts';
import { watchDevReady } from './dev-ready.ts';
import { refuseDebugStart } from './hardening.ts';
import { claimBlock } from './port-claims.ts';
import { containersOf, devCompose } from './services/compose.ts';
import { runComposeUp } from './services/compose-up.ts';
import { serviceEnvWithExample, unavailableService } from './services/reachability.ts';
import { type DevRecord, devRecordFile, readDevRecord } from './stop.ts';
import { hiddenSettings } from './ui/command-environment.ts';
import { defaultStudioPort, localStudioOrigin, studioLaunchOrigin } from './ui/prototype-origin.ts';

export { buffcorePackages, clearExpoCache } from './dev-expo-cache.ts';

/** The Docker services file: the product's, or BuffCore's own when in the BuffCore repository. */
export function composeFile(root: string): string {
  const file = [
    join(root, 'infra', 'docker', 'compose.yml'),
    join(root, '..', '..', 'infra', 'docker', 'compose.yml'),
  ].find((f) => existsSync(f));
  if (!file) throw new Error('No infra/docker/compose.yml');
  return file;
}

/** Where `ape dev` writes the product's containers as Compose services (`services/compose.ts`). */
export const containersFile = (root: string) => join(root, '.ape', 'compose.yml');

/** `docker compose` on the Docker services file and, with containers, the file written for them. */
export function composeArgs(root: string, containers: boolean): string[] {
  return ['compose', '-f', composeFile(root), ...(containers ? ['-f', containersFile(root)] : [])];
}

/**
 * `APE_DEV_SERVICES`: `docker` (the default) has `ape dev` and `ape services up` start Postgres,
 * Redis and storage in Docker; `external` starts no Docker, for stores that run elsewhere at the
 * addresses the environment names (a sandbox without Docker).
 */
export function externalServices(value = process.env.APE_DEV_SERVICES): boolean {
  if (!value || value === 'docker') return false;
  if (value === 'external') return true;
  throw new Error(
    `APE_DEV_SERVICES is "${value}": use docker (the default: Postgres, Redis and storage in Docker) or external (no Docker: the ones the environment names).`,
  );
}

/**
 * The Docker services, and the containers the product declares in the same Compose project, built
 * when they have a Dockerfile, each waited for until it answers healthy. False when
 * `APE_DEV_SERVICES=external` starts none, saying so; a product with containers is then refused,
 * since only Docker runs them.
 */
export async function servicesUp(
  root: string,
  product: Pick<ProductConfig, 'name' | 'processes'>,
  quiet = false,
): Promise<boolean> {
  if (externalServices()) {
    const names = containersOf(product.processes).map((c) => c.name);
    if (names.length) {
      throw new Error(
        `APE_DEV_SERVICES=external starts no Docker, but buffcore.config.ts declares containers, which only Docker runs: ${names.join(', ')}. Run this product where Docker runs.`,
      );
    }
    console.log(
      'APE_DEV_SERVICES=external: Docker not started; Postgres, Redis and storage are the ones the environment names.',
    );
    return false;
  }
  const text = devCompose(product.name, product.processes, root);
  if (text) {
    mkdirSync(join(root, '.ape'), { recursive: true });
    writeFileSync(containersFile(root), text);
  } else rmSync(containersFile(root), { force: true });
  const up = ['up', '-d', '--wait', ...(text ? ['--build'] : [])];
  const fallback =
    text && !quiet
      ? 'Docker services or containers did not start: is Docker running? Above, Docker says which and why.'
      : 'Docker services did not start. Is Docker running?';
  await runComposeUp([...composeArgs(root, Boolean(text)), ...up], quiet, fallback);
  return true;
}

/** Allow RustFS time to answer after Compose reports the container is running. */
async function startDevServices(root: string, product: ProductConfig): Promise<void> {
  const external = externalServices();
  const settings = external ? process.env : serviceEnvWithExample(root, process.env);
  let startupError: unknown;
  try {
    if (!external) await servicesUp(root, product, true);
  } catch (error) {
    startupError = error;
  }
  const message = await unavailableService(settings, root, external || startupError ? 0 : 5_000);
  if (message) throw new Error(message);
  if (startupError) throw startupError;
  if (external) await servicesUp(root, product);
}

/** The API's folder from the product's root: `''` in the playground, `apps/api/` in a product. */
export function apiFolder(root: string): string {
  return existsSync(join(root, 'src', 'server.ts')) ? '' : 'apps/api/';
}

/** One process `ape dev` runs: its name (the output's prefix), folder, command and added environment. */
export interface DevProcess {
  name: string;
  cwd: string;
  command: string;
  env?: Record<string, string>;
}

/** The addresses `ape dev` reads from the environment. */
export type DevEnv = Pick<
  CoreEnv,
  'APE_API_PORT' | 'APE_API_URL' | 'APE_ADMIN_URL' | 'APE_APP_URL'
>;

/**
 * What `ape dev` runs: the API with hot reload; each process the product declares in
 * `buffcore.config.ts` (`processes`), without reload, since a process may load models once (a
 * container, started with the Docker services, shows its output here); and the admin and web app
 * when present, each on the port in `APE_ADMIN_URL` or `APE_APP_URL` and told the API's address
 * (`APE_API_URL`). The scripts name no port, so `.env` is the one place that says it, and a second
 * checkout with its own block runs beside the first.
 */
export function devProcesses(
  root: string,
  declared: readonly ProductProcess[],
  env: DevEnv & Pick<CoreEnv, 'APE_ENV'>,
  /** Start Expo with its cache cleared (`clearExpoCache`). */
  clearApp = false,
  /** The product's `hardening`: its debug options refused before anything starts. */
  hardening?: Hardening,
): DevProcess[] {
  refuseDebugStart(hardening, {
    shell: process.env.NODE_OPTIONS,
    '.env': devSettings(root).NODE_OPTIONS,
  });
  const api = apiFolder(root);
  return [
    {
      name: 'api',
      cwd: root,
      command: `pnpm exec tsx watch --env-file-if-exists=.env ${api}src/server.ts`,
    },
    ...declared
      .filter((p): p is NodeProcess => !isContainer(p))
      .map(({ name, entry }) => {
        const file = `${api}${entry.replaceAll('\\', '/')}`;
        if (!existsSync(join(root, file))) {
          throw new Error(`buffcore.config.ts: process "${name}" entry ${file} does not exist`);
        }
        return {
          name,
          cwd: root,
          command: `pnpm exec tsx --env-file-if-exists=.env ${file}`,
        };
      }),
    ...containersOf(declared).map(({ name, build }) => {
      if (build && !existsSync(join(root, build, 'Dockerfile'))) {
        throw new Error(`buffcore.config.ts: process "${name}" has no ${build}/Dockerfile`);
      }
      // `-f <file>` twice, each file quoted for the shell.
      const [, ...files] = composeArgs(root, true);
      const quoted = files.map((arg) => (arg === '-f' ? arg : `"${arg}"`)).join(' ');
      const logs = 'logs --follow --no-log-prefix --tail 20';
      return { name, cwd: root, command: `docker compose ${quoted} ${logs} ${name}` };
    }),
    ...(['admin', 'app'] as const).flatMap((name) => {
      const dir = uiFolder(root, name);
      if (!dir) return [];
      const studioOrigin =
        name === 'app' && env.APE_ENV === 'development'
          ? studioLaunchOrigin(dir, localStudioOrigin(defaultStudioPort(env.APE_API_PORT)))
          : undefined;
      const address =
        name === 'admin'
          ? { VITE_API_URL: env.APE_API_URL, VITE_APP_URL: env.APE_APP_URL }
          : {
              EXPO_PUBLIC_API_URL: env.APE_API_URL,
              ...(studioOrigin ? { EXPO_PUBLIC_STUDIO_ORIGIN: studioOrigin } : {}),
            };
      const clear = name === 'app' && clearApp ? ' --clear' : '';
      const command = `pnpm dev --port ${devPorts(env)[name]}${clear}`;
      return [{ name, cwd: dir, command, env: address }];
    }),
  ];
}

/**
 * The admin and app are told the API's address as `APE_API_URL`. On this computer that address
 * must be the API's own port, or they would call another checkout's API (a copied `.env` where
 * only `APE_API_PORT` changed). A tunnel or network address is the developer's to name.
 */
export function checkApiAddress(env: DevEnv): void {
  const { hostname, port } = new URL(env.APE_API_URL);
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  if (here && Number(port) !== env.APE_API_PORT) {
    throw new Error(
      `APE_API_URL (${env.APE_API_URL}) is not on APE_API_PORT (${env.APE_API_PORT}). Set both, or the admin and app call another API.`,
    );
  }
}

/**
 * `.env`'s settings. Node reads its NODE_OPTIONS through --env-file before any code runs, as the
 * shell's, so `ape dev` refuses debugging options in either before starting anything.
 */
export const devSettings = (root: string): Record<string, string | undefined> => {
  const file = join(root, '.env');
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
};

/**
 * `ape dev`: Docker services and the product's containers (none with `APE_DEV_SERVICES=external`),
 * then the API with hot reload, the product's other declared processes, and the admin and web app
 * when the product has them, on the ports its `.env` (or shell) names. The containers keep running
 * with the Docker services.
 */
export async function dev(): Promise<void> {
  const root = findRoot();
  const env = loadEnv(root);
  checkApiAddress(env);
  // This product's block stays claimed, so `ape create` picks another one even while it is stopped.
  await claimBlock(root, String(Math.floor(env.APE_API_PORT / 100)));
  const product = await loadProduct(root);
  const app = uiFolder(root, 'app');
  const clear = app !== undefined && clearExpoCache(root, app);
  // Before the services: the product's debugging options are refused before anything starts.
  refuseDebugStart(product.hardening, {
    shell: process.env.NODE_OPTIONS,
    '.env': devSettings(root).NODE_OPTIONS,
  });
  await startDevServices(root, product);
  const entries = devProcesses(root, product.processes ?? [], env, clear, product.hardening);
  if (clear) console.log("BuffCore's packages changed: the app starts with Expo's cache cleared.");
  const values = devSettings(root);
  console.log(`API ${env.APE_API_URL} · admin ${env.APE_ADMIN_URL} · app ${env.APE_APP_URL}`);
  const containerNames = new Set(containersOf(product.processes).map(({ name }) => name));
  // Keep using the process record for this checkout; readers see each complete update.
  const record: DevRecord = { pid: process.pid, children: [] };
  const file = devRecordFile(root);
  const save = () => {
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(record));
    renameSync(temporary, file);
  };
  mkdirSync(join(root, '.ape'), { recursive: true });
  const children = entries.map(({ name, cwd, command, env: added }) => {
    const environment = { ...process.env, ...devAddresses(env), ...added };
    const child = spawn(command, {
      cwd,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: environment,
    });
    watchDevOutput(child, name, hiddenSettings(values, environment));
    if (child.pid) {
      const entry: DevRecord['children'][number] = { pid: child.pid, command, name };
      record.children.push(entry);
      child.once('exit', (code, signal) => {
        // For a container this child follows logs; its exit does not tell us the container's.
        if (containerNames.has(name) || readDevRecord(root)?.pid !== record.pid) return;
        if (code !== null) entry.exitCode = code;
        if (signal !== null) entry.signal = signal;
        save();
      });
    }
    return child;
  });
  const stopReady = watchDevReady(entries, children, env);
  save();
  /** Stop each process with its children (on Windows a shell's children outlive it otherwise). */
  const stop = () => {
    stopReady();
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      if (process.platform === 'win32' && child.pid) {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else child.kill();
    }
    rmSync(devRecordFile(root), { force: true });
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
