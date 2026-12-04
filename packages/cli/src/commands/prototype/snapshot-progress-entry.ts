// One entry of the snapshot journal: a drawn scene's result, its pictures, its binding and checksum.
import { createHash } from 'node:crypto';
import { copyFile, link, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { PrototypeProblem } from '@buffcore/contracts/prototype';
import { z } from 'zod';
import type { SceneResult } from './scene.ts';
import { sha256 } from './snapshot-hashes.ts';

const resultShape = z.object({
  screenshots: z.record(z.string(), z.string()),
  cut: z.array(z.string()),
  apiCalls: z.boolean().optional(),
  untrackedRequests: z.boolean().optional(),
  retried: z.literal(true).optional(),
  retryError: z.string().optional(),
  problems: z.array(PrototypeProblem),
  hints: z.array(
    z.object({
      scene: z.string(),
      theme: z.string(),
      mode: z.string(),
      locale: z.string(),
      detail: z.string(),
    }),
  ),
});

export async function atomicWrite(path: string, text: string) {
  const temp = `${path}.tmp`;
  await writeFile(temp, text);
  await rename(temp, path);
}

export async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export function shotNames(result: SceneResult, commit: string) {
  return Object.values(result.screenshots).map((path) => {
    const file = basename(path);
    if (path !== `${commit}/${file}` || !/^[^/\\:]+\.png$/.test(file)) throw new Error();
    return file;
  });
}

export async function stageShot(from: string, to: string) {
  try {
    await link(from, to);
  } catch (error) {
    // A worktree can be on a different disk. Unlink a name collision before copying.
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') await rm(to);
    await copyFile(from, to);
  }
}

/**
 * A scene's entry is bound to the run's identity, its place in the scene list, its own inputs and
 * the dev servers' runtime files its requests were checked against.
 */
export const sceneBinding = (
  identity: string,
  index: number,
  key: string,
  inputs: unknown,
  runtime: string | undefined,
) => JSON.stringify([identity, index, key, inputs ?? null, runtime ?? null]);

export async function fingerprint(
  binding: string,
  result: SceneResult,
  commit: string,
  folder: string,
) {
  const sum = createHash('sha256').update(binding).update(JSON.stringify(result));
  for (const file of shotNames(result, commit)) {
    const path = join(folder, file);
    if (!(await lstat(path)).isFile()) throw new Error();
    sum.update(sha256(await readFile(path)));
  }
  return sum.digest('hex');
}

export async function readScene(
  dir: string,
  commit: string,
  binding: string,
): Promise<SceneResult | undefined> {
  const saved = await readIfPresent(join(dir, 'result.json'));
  if (saved === undefined) return;
  const { checksum, result } = JSON.parse(saved) as { checksum: string; result: SceneResult };
  if (!resultShape.safeParse(result).success) throw new Error();
  if (checksum !== (await fingerprint(binding, result, commit, dir))) throw new Error();
  if (tracked(result)) return result;
}

/** Only a scene whose every request its fingerprint covers is kept. */
export const tracked = ({ apiCalls, untrackedRequests }: SceneResult) =>
  apiCalls === false && untrackedRequests === false;
