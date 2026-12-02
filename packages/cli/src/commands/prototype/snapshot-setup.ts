// What a snapshot run needs before it draws: its environment, locks, pin, servers and scenes.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type CoreEnv,
  coreEnvSchema,
  defineEnv,
  frameSizes,
  isContainer,
  type Scene,
  type Scenes,
  type Surface,
} from '@buffcore/config';
import { developmentOnly, findRoot, loadEnv, loadProduct } from '../../project.ts';
import { loadTheme } from '../design/sources.ts';
import { ownSceneKeys } from './own-scenes.ts';
import { sceneTimeoutSeconds } from './scene-render.ts';
import { type SceneSelection, sceneSelection } from './scene-selection.ts';
import { pickScenes, type SnapshotOptions } from './snapshot.ts';
import { pinSnapshotCheckout } from './snapshot-checkout.ts';
import {
  isLinkedCheckout,
  remakeRefused,
  type SnapshotEnvironment,
  snapshotEnvironment,
} from './snapshot-env.ts';
import { requireMemory } from './snapshot-pace.ts';
import type { SnapshotProgressSource } from './snapshot-progress.ts';
import { type SnapshotServers, snapshotServers } from './snapshot-servers.ts';
import { pruneShots } from './snapshot-shared-shots.ts';
import { takeRunLocks } from './snapshot-slots.ts';
import { validationDirectory } from './validation.ts';

/** The product's `prototype/scenes.ts`. */
export async function loadScenes(root: string): Promise<Scenes> {
  const file = join(root, 'prototype', 'scenes.ts');
  if (!existsSync(file)) throw new Error('No prototype/scenes.ts here (the ape-prototype skill).');
  const scenes = (await import(pathToFileURL(file).href)).default as Scenes;
  return existsSync(join(root, 'design/theme.ts'))
    ? { ...scenes, theme: await loadTheme(root) }
    : scenes;
}

function refused(error: unknown): boolean {
  if (error instanceof AggregateError)
    return error.errors.length > 0 && error.errors.every(refused);
  return error instanceof Error && 'code' in error && error.code === 'ECONNREFUSED';
}

/** Let the scene runner wait out a refusal. Keep the preflight for other server failures. */
export async function requireServers(
  urls: Record<Surface, string>,
  scenes: readonly Scene[],
): Promise<void> {
  for (const surface of new Set(scenes.map((s) => s.surface))) {
    const url = urls[surface];
    const up = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then(
      (res) => res.status < 500,
      (error: unknown) => error instanceof Error && refused(error.cause),
    );
    if (!up)
      throw new Error(
        `The ${surface} isn't answering at ${url}. Start the development servers (pnpm dev), then snapshot again.`,
      );
  }
}

export interface SetupFlags {
  /** Draw the scenes this branch changed before the others. */
  ownFirst?: boolean;
  scene?: SceneSelection;
  sceneTimeout?: number;
  remake?: boolean;
  pages?: number;
}

export interface Setup {
  root: string;
  own: SnapshotEnvironment | undefined;
  servers: Servers;
  scene: SceneSelection | undefined;
  picked: readonly Scene[];
  scenes: Awaited<ReturnType<typeof loadScenes>>;
  checkout: ReturnType<typeof pinSnapshotCheckout> | undefined;
  progress: SnapshotProgressSource | undefined;
  urls: SnapshotOptions['urls'];
  dir: string;
  options: Pick<
    SnapshotOptions,
    | 'scenes'
    | 'locales'
    | 'frames'
    | 'urls'
    | 'dir'
    | 'scene'
    | 'sceneTimeout'
    | 'root'
    | 'pages'
    | 'ownScenes'
  >;
  seconds(): number;
}
export type Servers = { own?: SnapshotServers; locks?: { release(): void } };

/** Everything a run needs before it draws: the environment, the locks, the pin, the servers. */
export async function setup(flags: SetupFlags, servers: Servers): Promise<Setup> {
  // Before anything starts, and for every run, main's too: the computer must have room for one.
  requireMemory();
  const scene = sceneSelection(flags.scene);
  const sceneTimeout =
    flags.sceneTimeout === undefined
      ? undefined
      : sceneTimeoutSeconds(String(flags.sceneTimeout)) * 1000;
  const root = findRoot();
  // A linked worktree runs on its own (snapshot-env.ts): no `.env`, no address from outside.
  const own = isLinkedCheckout(root) ? snapshotEnvironment(root) : undefined;
  if (own && flags.remake) throw remakeRefused();
  const env: CoreEnv = own ? defineEnv(coreEnvSchema, own.base) : loadEnv(root);
  developmentOnly(env, 'prototype snapshot');
  if (own) {
    // One snapshot per change and two per repository; main's runs take neither.
    servers.locks = await takeRunLocks(root);
    await pruneShots(root);
  }
  const checkout = flags.remake ? undefined : pinSnapshotCheckout(root);
  const progress = scene === undefined ? checkout?.progress() : undefined;
  const [product, scenes] = await Promise.all([loadProduct(root), loadScenes(root)]);
  // A linked worktree's addresses are the run's own: they are filled in when its servers start.
  const urls: SnapshotOptions['urls'] = own
    ? ({} as SnapshotOptions['urls'])
    : { app: env.APE_APP_URL, admin: env.APE_ADMIN_URL, api: env.APE_API_URL };
  if (own) servers.own = snapshotServers(root, own, urls);
  for (const process of own ? [] : (product.processes ?? [])) {
    if (isContainer(process) && process.port)
      urls[process.name] = `http://127.0.0.1:${process.port}`;
  }
  // An unknown scene is refused before anything runs; only the surfaces snapshotted must answer.
  const picked = pickScenes(scenes, scene);
  if (servers.own) {
    if (scene !== undefined) await servers.own.prepare(picked);
  } else if (flags.remake || scene !== undefined) await requireServers(urls, picked);
  if (process.env.APE_SNAPSHOT_VALIDATION_COMMIT !== undefined) checkout?.check();
  const ownScenes = flags.ownFirst ? await ownSceneKeys(root, picked) : undefined;
  const dir = validationDirectory(root);
  const started = performance.now();
  return {
    root,
    own,
    servers,
    scene,
    picked,
    scenes,
    checkout,
    progress,
    urls,
    dir,
    options: {
      scenes,
      locales: product.locales,
      frames: frameSizes(product),
      urls,
      dir,
      scene,
      sceneTimeout,
      root,
      pages: flags.pages,
      ownScenes,
    },
    seconds: () => Math.round((performance.now() - started) / 1000),
  };
}
