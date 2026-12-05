// Build the release locally through deploy's build step; no save, SSH or publishing step.
import { findRoot, loadProduct } from '../../project.ts';
import { buildImages, type Local, local } from '../server/build.ts';
import { imagePlan, workspaceOf } from '../server/deploy.ts';
import { dockerfile } from '../server/image.ts';
import { type ImageReader, imageIdOf } from '../server/image-id.ts';
import {
  type PackageReader,
  packageVersions,
  systemPackagesOf,
} from '../server/system-packages.ts';
import { type Runner, shell } from './runner.ts';
import { t } from './server-text.ts';

export interface ServerBuildOptions {
  platform?: string;
  json?: boolean;
  local?: boolean;
  builder?: string;
  simulator?: boolean;
}

export interface ServerBuildResult {
  image: string;
  id: string;
  commit: string;
  containers: { name: string; image: string; id: string }[];
  /** The system packages' installed versions in the image (`server.systemPackages`); `{}` for none. */
  systemPackages: Record<string, string>;
}

export interface ServerBuildDeps {
  root?: string;
  local?: Local;
  run?: Runner;
  log?: (line: string) => void;
  readImage?: ImageReader;
  readPackages?: PackageReader;
}

/** Only a failure after the build starts is exit 1; preparation failures are refusals (2). */
export class ServerBuildFailed extends Error {}

async function imageId(image: string, read?: ImageReader): Promise<string> {
  try {
    return await imageIdOf(image, read);
  } catch {
    throw new Error(t('build.server.inspect', { image }));
  }
}

/** The commit's product and container images, built exactly as deploy builds them. */
export async function buildServer(
  options: ServerBuildOptions,
  deps: ServerBuildDeps = {},
): Promise<ServerBuildResult> {
  if (options.local || options.builder || options.simulator)
    throw new Error(t('build.server.flags'));
  const { root = findRoot(), local: here = local, run = shell } = deps;
  const product = await loadProduct(root);
  if (!/^[a-z][a-z0-9-]*$/.test(product.name))
    throw new Error(t('build.server.name', { name: product.name }));
  const workspace = workspaceOf(root);
  const commit = here.commit(workspace);
  if (commit.changed) throw new Error(t('build.server.changed'));
  const systemPackages = systemPackagesOf(product);
  const plan = imagePlan(root, workspace, {
    name: product.name,
    commit: commit.sha,
    systemPackages,
  });
  const docker = dockerfile(plan);
  const info = run('docker info --format "{{.ServerVersion}}"', {
    cwd: workspace,
    capture: true,
    minutes: 1,
  });
  if (info.code !== 0) throw new Error(t('build.server.docker'));
  const where = { root, workspace, sha: commit.sha, platform: options.platform ?? 'linux/amd64' };
  const log = deps.log ?? (options.json ? console.error : console.log);
  try {
    const { tags, built } = await buildImages(here, where, product, docker, {
      json: Boolean(options.json),
      log,
      tag: commit.sha,
      packages: systemPackages,
    });
    const images = [];
    for (const image of tags) images.push({ image, id: await imageId(image, deps.readImage) });
    return {
      ...(images[0] as { image: string; id: string }),
      commit: commit.sha,
      containers: images.slice(1).map((image, i) => ({ name: built.names[i] as string, ...image })),
      systemPackages: await packageVersions(
        tags[0] as string,
        systemPackages,
        where.platform,
        deps.readPackages,
      ),
    };
  } catch (error) {
    throw new ServerBuildFailed(error instanceof Error ? error.message : String(error));
  }
}

/** Keep stdout to exactly one result object with --json, and build output on stderr. */
export async function buildServerAction(
  options: ServerBuildOptions,
  deps: ServerBuildDeps = {},
): Promise<void> {
  try {
    const result = await buildServer(options, deps);
    if (options.json) console.log(JSON.stringify({ ok: true, ...result }));
    else {
      for (const image of [result, ...result.containers])
        console.log(t('build.server.made', { image: image.image, id: image.id }));
    }
    process.exitCode = 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (options.json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    process.exitCode = error instanceof ServerBuildFailed ? 1 : 2;
  }
}
