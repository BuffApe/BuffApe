import { rmSync } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { commandT } from '../ui/commands.ts';
import { locale, number, t } from './messages.ts';
import type { Run, SceneResult } from './scene.ts';
import { SnapshotCheckoutChanged } from './snapshot-checkout.ts';
import { plainData, sceneData, sha256 } from './snapshot-hashes.ts';
import {
  atomicWrite,
  fingerprint,
  readIfPresent,
  readScene,
  sceneBinding,
  shotNames,
  stageShot,
  tracked,
} from './snapshot-progress-entry.ts';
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

interface Scenes {
  /** Every scene the product has: a scene's entry is named by its place here. */
  all: readonly Scene[];
  /** The scenes this run draws (`--scene` picks some); the others' entries are left alone. */
  picked: readonly Scene[];
  /** Each scene's own inputs (its fingerprint), bound into its entry. */
  inputs: ReadonlyMap<string, unknown> | undefined;
}

/** Only marked scenes count. A corrupt marked scene invalidates the run as a whole. */
async function readScenes(
  dir: string,
  identity: string,
  scenes: Scenes,
  commit: string,
  runtime: string | undefined,
) {
  const saved = new Map<string, SceneResult>();
  const index = new Map(scenes.all.map((scene, i) => [scene.key, i]));
  try {
    if ((await readIfPresent(join(dir, 'progress.json'))) !== identity) return;
    for (const scene of scenes.picked) {
      const i = index.get(scene.key) as number;
      const result = await readScene(
        join(dir, String(i)),
        commit,
        sceneBinding(identity, i, scene.key, scenes.inputs?.get(scene.key), runtime),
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
  scenes: Scenes,
  commit: string,
  runtime: () => string | undefined,
) {
  const { dir } = source;
  const identityPath = join(dir, 'progress.json');
  const boundRuntime = runtime();
  const old = await readScenes(dir, identity, scenes, commit, boundRuntime);
  const saved = old ?? new Map<string, SceneResult>();
  if (!old) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    await mkdir(dir);
    await atomicWrite(identityPath, identity);
  }
  const indices = new Map(scenes.all.map((scene, i) => [scene.key, i]));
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
      if (runtime() !== boundRuntime) throw new SnapshotCheckoutChanged(commit, commit);
      source.check();
    } catch (error) {
      invalidate();
      throw error;
    }
  };
  return {
    check,
    valid: () => valid,
    remaining: scenes.picked.filter((scene) => !saved.has(scene.key)),
    async draw(scene: Scene, run: Run, draw: Draw) {
      const index = indices.get(scene.key) as number;
      const out = sceneDir(scene.key);
      await rm(out, { recursive: true, force: true });
      await mkdir(out);
      const result = await draw({ ...run, out });
      if (
        valid &&
        tracked(result) &&
        !result.problems.some((problem) => problem.check === 'render')
      ) {
        const checksum = await fingerprint(
          sceneBinding(identity, index, scene.key, scenes.inputs?.get(scene.key), runtime()),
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
    /** Every picked scene was drawn: drop their entries, and the journal when none is left. */
    async finish() {
      for (const scene of scenes.picked)
        await rm(sceneDir(scene.key), { recursive: true, force: true });
      const left = (await readdir(dir)).filter((name) => /^\d+$/.test(name));
      if (!left.length) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}

function comparableScenes(scenes: readonly Scene[]) {
  try {
    return scenes.every((scene) => plainData(sceneData(scene.props)));
  } catch {
    return false;
  }
}

/**
 * The one saved run lives in Git's validation storage, outside publication and child cleanup. A run
 * that stops, crashes or has a scene that failed to draw keeps its finished scenes; a run that drew
 * every scene it picked (findings or not) drops their entries.
 */
export async function withSnapshotProgress<
  T extends { problems: readonly { check: string; scene?: string }[] },
>(
  source: SnapshotProgressSource,
  inputs: () => Promise<unknown>,
  { all, picked, inputs: own }: Scenes,
  commit: string,
  write: (remaining: readonly Scene[], progress?: SnapshotProgress) => Promise<T>,
  runtime: () => string | undefined = () => undefined,
): Promise<T> {
  const release = await takeProgressSlot(source.dir);
  if (!release) return write(picked);
  try {
    if (!source.identity || !comparableScenes(picked)) {
      await rm(source.dir, { recursive: true, force: true, maxRetries: 3 });
      return await write(picked);
    }
    const identity = JSON.stringify({
      version: 4,
      hash: sha256(JSON.stringify([source.identity, await inputs()])),
    });
    const progress = await journal(source, identity, { all, picked, inputs: own }, commit, runtime);
    let drawn = false;
    try {
      progress.check();
      const finished = picked.length - progress.remaining.length;
      if (finished) {
        const first = progress.remaining[0];
        const next = first === undefined ? picked.length : picked.indexOf(first) + 1;
        process.stderr.write(
          `${t('prototype.continuing', {
            next: number(next),
            total: number(picked.length),
            count: finished,
          })}
`,
        );
        const digits = new Intl.NumberFormat(locale(), { useGrouping: false });
        console.log(
          commandT('ui.snapshot.progress.total', {
            done: digits.format(finished),
            total: digits.format(picked.length),
          }),
        );
      }
      const report = await write(progress.remaining, progress);
      // Only this run's scenes count: a kept scene's old render failure is not this run's.
      const mine = new Set(picked.map((scene) => scene.key));
      drawn = !report.problems.some(
        (problem) => problem.check === 'render' && mine.has(problem.scene ?? ''),
      );
      return report;
    } finally {
      if (!progress.valid())
        await rm(source.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      else if (drawn) await progress.finish().catch(() => {});
    }
  } finally {
    release();
  }
}
