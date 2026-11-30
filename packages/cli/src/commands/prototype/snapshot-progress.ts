import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { copyFile, link, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { PrototypeProblem } from '@buffcore/contracts/prototype';
import { z } from 'zod';
import { commandT } from '../ui/commands.ts';
import { locale, number, t } from './messages.ts';
import type { Run, SceneResult } from './scene.ts';
import { plainData, sha256 } from './snapshot-hashes.ts';
import { takeProgressSlot } from './snapshot-storage.ts';

interface PinnedProgressSource {
  dir: string;
  identity: readonly string[];
  same(): boolean;
  check(): void;
}

export type SnapshotProgressSource = PinnedProgressSource | { dir: string; identity?: undefined };

type Draw = (run: Run) => Promise<SceneResult>;
export interface SnapshotProgress {
  collect(scenes: readonly Scene[], run: Run): Promise<SceneResult[]>;
  draw(scene: Scene, run: Run, draw: Draw): Promise<SceneResult>;
  check(): void;
}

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

async function atomicWrite(path: string, text: string) {
  const temp = `${path}.tmp`;
  await writeFile(temp, text);
  await rename(temp, path);
}

async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function shotNames(result: SceneResult, commit: string) {
  return Object.values(result.screenshots).map((path) => {
    const file = basename(path);
    if (path !== `${commit}/${file}` || !/^[^/\\:]+\.png$/.test(file)) throw new Error();
    return file;
  });
}

async function stageShot(from: string, to: string) {
  try {
    await link(from, to);
  } catch (error) {
    // A worktree can be on a different disk. Unlink a name collision before copying.
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') await rm(to);
    await copyFile(from, to);
  }
}

const sceneBinding = (identity: string, index: number, key: string) =>
  JSON.stringify([identity, index, key]);

async function fingerprint(binding: string, result: SceneResult, commit: string, folder: string) {
  const sum = createHash('sha256').update(binding).update(JSON.stringify(result));
  for (const file of shotNames(result, commit)) {
    const path = join(folder, file);
    if (!(await lstat(path)).isFile()) throw new Error();
    sum.update(sha256(await readFile(path)));
  }
  return sum.digest('hex');
}

async function readScene(
  dir: string,
  commit: string,
  binding: string,
): Promise<SceneResult | undefined> {
  const saved = await readIfPresent(join(dir, 'result.json'));
  if (saved === undefined) return;
  const { checksum, result } = JSON.parse(saved) as { checksum: string; result: SceneResult };
  if (!resultShape.safeParse(result).success) throw new Error();
  if (checksum !== (await fingerprint(binding, result, commit, dir))) throw new Error();
  return result;
}

/** Only marked scenes count. A corrupt marked scene invalidates the run as a whole. */
async function readScenes(dir: string, identity: string, scenes: readonly Scene[], commit: string) {
  const saved = new Map<string, SceneResult>();
  try {
    if ((await readIfPresent(join(dir, 'progress.json'))) !== identity) return;
    for (const [i, scene] of scenes.entries()) {
      const result = await readScene(
        join(dir, String(i)),
        commit,
        sceneBinding(identity, i, scene.key),
      );
      if (result) saved.set(scene.key, result);
    }
    return saved;
  } catch {
    return undefined;
  }
}

async function journal(
  source: PinnedProgressSource,
  identity: string,
  scenes: readonly Scene[],
  commit: string,
) {
  const { dir } = source;
  const identityPath = join(dir, 'progress.json');
  const old = await readScenes(dir, identity, scenes, commit);
  const saved = old ?? new Map<string, SceneResult>();
  if (!old) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    await mkdir(dir);
    await atomicWrite(identityPath, identity);
  }
  const indices = new Map(scenes.map((scene, i) => [scene.key, i]));
  const sceneDir = (key: string) => join(dir, String(indices.get(key)));
  const resumed = saved.size > 0;
  let valid = true;
  const invalidate = () => {
    valid = false;
    rmSync(identityPath, { force: true });
  };
  const check = () => {
    if (!resumed) return;
    try {
      source.check();
    } catch (error) {
      invalidate();
      throw error;
    }
  };
  return {
    check,
    valid: () => valid,
    remaining: scenes.filter((scene) => !saved.has(scene.key)),
    async draw(scene: Scene, run: Run, draw: Draw) {
      const index = indices.get(scene.key) as number;
      const out = sceneDir(scene.key);
      await rm(out, { recursive: true, force: true });
      await mkdir(out);
      const result = await draw({ ...run, out });
      if (valid && !result.problems.some((problem) => problem.check === 'render')) {
        const checksum = await fingerprint(
          sceneBinding(identity, index, scene.key),
          result,
          run.commit,
          out,
        );
        if (resumed) check();
        else if (!source.same()) invalidate();
        if (valid)
          await atomicWrite(join(out, 'result.json'), JSON.stringify({ checksum, result }));
      }
      saved.set(scene.key, result);
      return result;
    },
    async collect(scenes: readonly Scene[], run: Run) {
      const results = [];
      for (const scene of scenes) {
        const result = saved.get(scene.key);
        if (!result) throw new Error();
        for (const file of shotNames(result, run.commit))
          await stageShot(join(sceneDir(scene.key), file), join(run.out, file));
        results.push(result);
      }
      return results;
    },
  };
}

function comparableScenes(scenes: readonly Scene[]) {
  try {
    return scenes.every((scene) => plainData(scene.props));
  } catch {
    return false;
  }
}

/** The one saved run lives in Git's validation storage, outside publication and child cleanup. */
export async function withSnapshotProgress<T>(
  source: SnapshotProgressSource,
  inputs: () => Promise<unknown>,
  scenes: readonly Scene[],
  commit: string,
  write: (remaining: readonly Scene[], progress?: SnapshotProgress) => Promise<T>,
): Promise<T> {
  const release = await takeProgressSlot(source.dir);
  if (!release) return write(scenes);
  try {
    if (!source.identity || !comparableScenes(scenes)) {
      await rm(source.dir, { recursive: true, force: true, maxRetries: 3 });
      return await write(scenes);
    }
    const identity = JSON.stringify({
      version: 2,
      hash: sha256(JSON.stringify([source.identity, await inputs()])),
    });
    const progress = await journal(source, identity, scenes, commit);
    let complete = false;
    try {
      progress.check();
      const finished = scenes.length - progress.remaining.length;
      if (finished) {
        const first = progress.remaining[0];
        const next = first === undefined ? scenes.length : scenes.indexOf(first) + 1;
        process.stderr.write(
          `${t('prototype.continuing', {
            next: number(next),
            total: number(scenes.length),
            count: finished,
          })}\n`,
        );
        const digits = new Intl.NumberFormat(locale(), { useGrouping: false });
        console.log(
          commandT('ui.snapshot.progress.total', {
            done: digits.format(finished),
            total: digits.format(scenes.length),
          }),
        );
      }
      const report = await write(progress.remaining, progress);
      complete = true;
      return report;
    } finally {
      if (complete || !progress.valid())
        await rm(source.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  } finally {
    release();
  }
}
