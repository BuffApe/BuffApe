// The Docker services `ape dev` and `ape services up` start: Postgres, Redis and storage, and the
// containers the product declares, in one Compose project, or none with APE_DEV_SERVICES=external.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProductConfig } from '@buffcore/config';
import { containersOf, devCompose } from './services/compose.ts';
import { runComposeUp } from './services/compose-up.ts';
import { serviceEnvWithExample, unavailableService } from './services/reachability.ts';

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
export async function startDevServices(root: string, product: ProductConfig): Promise<void> {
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
