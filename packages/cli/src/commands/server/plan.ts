// What a server runs, read from the product: its name and address, the images of its development
// Postgres and Redis by digest, its processes and containers, and the page door's paths.
import { spawnSync } from 'node:child_process';
import { isContainer, isEnabled, type NodeProcess } from '@buffcore/config';
import { isRootPage } from '@buffcore/server';
import { loadProduct } from '../../project.ts';
import { apiFolder, composeFile } from '../dev.ts';
import { surfaceDir } from '../prototype/export.ts';
import { containersOf } from '../services/compose.ts';
import type { ServerPlan } from './files.ts';
import { consoleParts, declaredPages, publicClashes } from './pages.ts';

/** The stack's own services, which no process of the product may be named. */
const TAKEN = ['postgres', 'redis', 'caddy', 'ape'];

/** The digests Docker here has for an image (`docker image inspect`'s RepoDigests). */
function repoDigests(ref: string): string[] {
  const inspect = spawnSync(
    'docker',
    ['image', 'inspect', '--format', '{{json .RepoDigests}}', ref],
    {
      encoding: 'utf8',
    },
  );
  return inspect.status === 0 ? ((JSON.parse(inspect.stdout) as string[] | null) ?? []) : [];
}

/**
 * An image named by its digest as well, the one the developer's Docker runs, so the server pulls
 * exactly that: `postgres:18@sha256:…`. One named by digest already is kept.
 */
export function pinImage(ref: string, digests: (ref: string) => string[] = repoDigests): string {
  if (ref.includes('@sha256:')) return ref;
  const repository = ref.replace(/:[^/:]+$/, '');
  const digest = digests(ref)
    .find((d) => d.split('@')[0] === repository)
    ?.split('@')[1];
  if (!digest) {
    throw new Error(
      `Docker here has no ${ref} to pin: pull it (ape dev does), then run ape server setup again.`,
    );
  }
  return `${ref}@${digest}`;
}

/**
 * The images of the product's development Postgres and Redis, read from its Docker services file
 * and named by digest.
 */
export function serviceImages(root: string): ServerPlan['images'] {
  const file = composeFile(root);
  const config = spawnSync('docker', ['compose', '-f', file, 'config', '--format', 'json'], {
    encoding: 'utf8',
  });
  if (config.status !== 0)
    throw new Error(`docker compose could not read ${file}. Is Docker running?`);
  const services = JSON.parse(config.stdout).services ?? {};
  const image = (name: string) => {
    const value = services[name]?.image;
    if (typeof value !== 'string') throw new Error(`${file} has no ${name} service with an image.`);
    return pinImage(value);
  };
  return { postgres: image('postgres'), redis: image('redis') };
}

/** What the server runs: the product's name, its address, the images, its services and containers. */
export async function planFor(
  root: string,
  site: Pick<ServerPlan, 'address' | 'tls'>,
  images: (root: string) => ServerPlan['images'] = serviceImages,
  pages: (root: string) => Promise<string[]> = declaredPages,
): Promise<ServerPlan> {
  const product = await loadProduct(root);
  const { name, processes = [] } = product;
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new Error(`The product's name, ${name}, must be lowercase letters, digits and dashes.`);
  }
  const api = apiFolder(root);
  const taken = processes.find((p) => TAKEN.includes(p.name));
  if (taken) throw new Error(`A process can't be named ${taken.name}: the server's stack has one.`);
  const services = [
    { name: 'api', entry: `${api}src/server.ts` },
    ...processes
      .filter((p): p is NodeProcess => !isContainer(p))
      .map(({ name, entry, size, count }) => ({
        name,
        entry: `${api}${entry.replaceAll('\\', '/')}`,
        ...(size ? { size } : {}),
        ...(count ? { count } : {}),
      })),
  ];
  const containers = containersOf(processes);
  const declared = await pages(root);
  // The root and the fallback aren't Caddy paths: with them, the console's parts are listed.
  const atRoot = declared.some((path) => isRootPage(path));
  const own = declared.filter((path) => !isRootPage(path));
  if (atRoot)
    for (const line of publicClashes(root, own, product.locales ?? [])) console.warn(line);
  return {
    name,
    ...site,
    images: images(root),
    services,
    ...(containers.length ? { containers } : {}),
    push: isEnabled(product, 'push'),
    ...(product.hardening ? { hardening: product.hardening } : {}),
    ...(surfaceDir(root, 'app') ? { web: true } : {}),
    ...(own.length ? { pages: own } : {}),
    ...(atRoot ? { root: { console: await consoleParts(root) } } : {}),
  };
}
