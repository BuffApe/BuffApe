// What `ape deploy` does on the developer's computer: read the commit, build the image from it
// with Docker, and stream the image out for the server. Every Docker call has a time limit, so a
// stuck Docker fails the deploy instead of hanging it.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { Readable } from 'node:stream';
import { createGzip } from 'node:zlib';
import type { ProductConfig } from '@buffcore/config';
import { builtImage, containersOf } from '../services/compose.ts';
import { stopTree } from '../ui/runner.ts';
import { packagesFailed } from './system-packages.ts';

/** The Dockerfile's name inside the build context (added to the commit's files). */
export const DOCKERFILE = 'ape.Dockerfile';
/** The image is never built from prototype screenshots (most of a repository's size). */
export const EXCLUDED = ':(exclude,glob)**/prototype/snapshots/**';
/** How long a build may take (a first build downloads every package) and a save. */
const BUILD_MINUTES = 30;
const SAVE_MINUTES = 10;

/** The deploy's local steps; tests stand in for them. */
export interface Local {
  /** The workspace's commit, and whether tracked files changed since. */
  commit(workspace: string): { sha: string; changed: boolean };
  /**
   * Build `tag` for `platform` from the commit's files and the Dockerfile; what Docker says shows
   * here, or on stderr (`toStderr`, for `--json`).
   */
  build(
    workspace: string,
    sha: string,
    text: string,
    tag: string,
    platform: string,
    toStderr?: boolean,
  ): Promise<void>;
  /**
   * Build `tag` from one folder of the commit, its own context with its Dockerfile (a container's,
   * `services/<name>`), labelled as the product's image is.
   */
  buildFolder(
    workspace: string,
    sha: string,
    folder: string,
    tag: string,
    options: { platform: string; labels: Record<string, string>; toStderr?: boolean },
  ): Promise<void>;
  /** The images, as `docker save` writes them, gzipped. */
  save(tags: string[]): Readable;
}

/** The build's context: the commit's files and the Dockerfile, as one tar on git's output. */
export function archiveArgs(sha: string, dockerfilePath: string): string[] {
  return ['archive', '--format=tar', `--add-file=${dockerfilePath}`, sha, '--', '.', EXCLUDED];
}

function git(workspace: string, args: string[]): string {
  const result = spawnSync('git', args, { cwd: workspace, encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(`git ${args[0]} failed in ${workspace}: is it a git repository?`);
  return result.stdout.trim();
}

/** The context of a folder of the commit, from the workspace: `git archive <sha>:./<folder>`. */
export const folderArchiveArgs = (sha: string, folder: string) => [
  'archive',
  '--format=tar',
  `${sha}:./${folder.replaceAll('\\', '/')}`,
];

/** git's tar on its output piped into `docker build`, which reads it as the context. */
async function buildFrom(
  workspace: string,
  archiveArgs: string[],
  buildArgs: string[],
  toStderr: boolean,
): Promise<void> {
  const archive = spawn('git', archiveArgs, {
    cwd: workspace,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const build = spawn('docker', buildArgs, {
    stdio: ['pipe', toStderr ? 2 : 'inherit', 'inherit'],
  });
  build.stdin?.on('error', () => {});
  archive.stdout?.pipe(build.stdin as NodeJS.WritableStream);
  // When both fail, the build's error says more (git stops once the build stops reading).
  const results = await Promise.allSettled([
    ended(build, 'docker build', BUILD_MINUTES),
    ended(archive, 'git archive', BUILD_MINUTES),
  ]);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}

/**
 * A process's end: its exit code 0, or an error naming it. Past its time limit it is stopped with
 * everything it started: spawn's own timeout stops only `docker build`, and on Windows its
 * `docker-buildx.exe` kept running, holding the build cache, so the next deploy hung.
 */
export function ended(child: ChildProcess, what: string, minutes: number): Promise<void> {
  let stopped = false;
  const timer = setTimeout(() => {
    stopped = true;
    stopTree(child);
  }, minutes * 60_000);
  return new Promise((resolve, reject) => {
    child.on('error', () => reject(new Error(`${what}: is it installed and on the PATH?`)));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      if (stopped)
        return reject(new Error(`${what} took longer than ${minutes} minutes: is Docker running?`));
      reject(new Error(`${what} failed (exit code ${code}); see above.`));
    });
  });
}

export const local: Local = {
  commit(workspace) {
    return {
      sha: git(workspace, ['rev-parse', 'HEAD']),
      changed: git(workspace, ['status', '--porcelain', '--untracked-files=no']) !== '',
    };
  },

  async build(workspace, sha, text, tag, platform, toStderr = false) {
    const dir = mkdtempSync(join(tmpdir(), 'ape-deploy-'));
    try {
      writeFileSync(join(dir, DOCKERFILE), text);
      const build = ['build', '--platform', platform, '--provenance=false', '-t', tag];
      await buildFrom(
        workspace,
        archiveArgs(sha, join(dir, DOCKERFILE)),
        [...build, '-f', DOCKERFILE, '-'],
        toStderr,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },

  async buildFolder(workspace, sha, folder, tag, { platform, labels, toStderr = false }) {
    const label = Object.entries(labels).flatMap(([key, value]) => ['--label', `${key}=${value}`]);
    const build = ['build', '--platform', platform, '--provenance=false', ...label, '-t', tag, '-'];
    await buildFrom(workspace, folderArchiveArgs(sha, folder), build, toStderr);
  },

  save(tags) {
    const save = spawn('docker', ['save', ...tags], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const gzip = createGzip();
    ended(save, 'docker save', SAVE_MINUTES).catch((error) => gzip.destroy(error));
    return (save.stdout as Readable).pipe(gzip);
  },
};

/**
 * Build the product's image from the commit, under its own tag (so a deploy loading at the same
 * moment never takes this one's place), then each container with a Dockerfile from its folder of
 * the same commit, under the same source. Answers the tags to ship, the product's first.
 */
export async function buildImages(
  here: Local,
  where: { root: string; workspace: string; sha: string; platform: string },
  product: ProductConfig,
  { text, source }: { text: string; source: string },
  {
    json,
    log,
    tag = source,
    packages = [],
  }: { json: boolean; log: (line: string) => void; tag?: string; packages?: readonly string[] },
) {
  const { root, workspace, sha, platform } = where;
  const image = `${product.name}:${tag}`;
  log('Building the image...');
  try {
    await here.build(workspace, sha, text, image, platform, json);
  } catch (error) {
    if (!packages.length) throw error;
    throw new Error(`${(error as Error).message} ${packagesFailed(packages)}`);
  }
  const containers = containersOf(product.processes).filter((c) => c.build);
  const tags = [image];
  for (const c of containers) {
    log(`Building ${c.name}'s image...`);
    const folder = relative(workspace, join(root, c.build as string));
    const built = `${builtImage(product.name, c.name)}:${tag}`;
    const labels = { 'ape.product': product.name, 'ape.source': source };
    await here.buildFolder(workspace, sha, folder, built, { platform, labels, toStderr: json });
    tags.push(built);
  }
  return { tags, built: { source, names: containers.map((c) => c.name) } };
}
