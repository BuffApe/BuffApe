// The product's containers as Compose services, decided here and nowhere else: the same for
// `ape dev` and CI (`.ape/compose.yml`, beside the Docker services file) as for the server
// (`/srv/<name>/compose.yml`, from `ape server setup`). Each listens on 127.0.0.1:<port> only,
// runs within its size, and keeps its data in a named volume, `<product>-<process>`, which the
// backups hold (`volumes.ts`). Pure functions, so a test reads exactly what runs.
import { isAbsolute, join } from 'node:path';
import { type ContainerProcess, isContainer, type ProductProcess } from '@buffcore/config';

/** The Docker volume a container keeps its data in: the same name in development and on a server. */
export const volumeName = (product: string, process: string) => `${product}-${process}`;
/** The image `ape deploy` builds for a container with a Dockerfile, and loads on the server. */
export const builtImage = (product: string, process: string) => `${product}-${process}`;

/** The declared containers. */
export const containersOf = (processes: readonly ProductProcess[] = []) =>
  processes.filter(isContainer);

const quoted = JSON.stringify;
const list = (items: readonly string[]) => `[${items.map((item) => quoted(item)).join(', ')}]`;
const slashes = (path: string) => path.replaceAll('\\', '/');

/** Where the services run: here (`ape dev`, CI), built from the product's root; or on a server. */
export type Where = { dev: string } | 'server';

/** Where its image comes from: the folder built here, the image deploy loaded, or the pinned one. */
function imageLines(product: string, c: ContainerProcess, where: Where): string[] {
  if (c.image) return [`    image: ${quoted(c.image)}`];
  if (where === 'server') {
    // Loaded by ape deploy, never from a registry: an image there with the same name must not run.
    return [`    image: ${builtImage(product, c.name)}`, '    pull_policy: never'];
  }
  const folder = isAbsolute(c.build ?? '') ? (c.build as string) : join(where.dev, c.build ?? '');
  return [`    build: ${quoted(slashes(folder))}`];
}

/** One container's service. */
function service(product: string, c: ContainerProcess, where: Where, coreDumps: boolean): string {
  const server = where === 'server';
  const count = c.count ?? 1;
  return [
    `  ${c.name}:`,
    // On a server, its logs rotate and a deploy stops it gracefully (`files.ts`).
    ...(server ? ['    <<: [*logs, *stop]'] : []),
    ...imageLines(product, c, where),
    ...(c.port ? [`    ports: ${list([`127.0.0.1:${c.port}:${c.port}`])}`] : []),
    ...(c.volume ? [`    volumes: ${list([`${c.name}:${c.volume}`])}`] : []),
    '    healthcheck:',
    `      test: ${list(['CMD', ...c.health])}`,
    '      interval: 5s',
    '      start_period: 60s',
    '      retries: 3',
    `    cpus: ${c.size.cpus}`,
    `    mem_limit: ${c.size.memoryMb}m`,
    ...(server && count > 1 ? [`    scale: ${count}`] : []),
    ...(server ? ['    restart: unless-stopped'] : []),
    // On a server a crash writes no core dump unless the product keeps them (hardening.coreDumps).
    ...(server && !coreDumps ? ['    ulimits: { core: 0 }'] : []),
  ].join('\n');
}

/** The containers' services, and their volumes' entries, for a compose file's two sections. */
export function containerServices(
  product: string,
  processes: readonly ProductProcess[] | undefined,
  where: Where,
  coreDumps = false,
): { services: string[]; volumes: string[] } {
  const containers = containersOf(processes);
  return {
    services: containers.map((c) => service(product, c, where, coreDumps)),
    volumes: containers
      .filter((c) => c.volume)
      .map((c) => `  ${c.name}:\n    name: ${volumeName(product, c.name)}`),
  };
}

/**
 * `.ape/compose.yml`: the containers, beside the product's Docker services file in the same
 * Compose project. Written by `ape dev` and `ape services up`; null when there are none.
 */
export function devCompose(
  product: string,
  processes: readonly ProductProcess[] | undefined,
  root: string,
): string | null {
  const { services, volumes } = containerServices(product, processes, { dev: root });
  if (services.length === 0) return null;
  return `${[
    "# The containers buffcore.config.ts declares, written by ape dev and ape services up: don't",
    '# edit it, change the declaration. Compose reads it after infra/docker/compose.yml.',
    'services:',
    services.join('\n\n'),
    ...(volumes.length ? ['', 'volumes:', ...volumes] : []),
  ].join('\n')}\n`;
}
