// The check a scene drawn with in-place looks must pass: its last look, which carries the most
// state left by earlier looks, drawn again by a fresh load in a new context must give the same
// picture and the same findings. Otherwise the scene is drawn again with full loads.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Scene } from '@buffcore/config';
import type { PrototypeProblem } from '@buffcore/contracts/prototype';
import type { Browser, Page } from 'playwright-core';
import { openScene } from './browser.ts';
import { dataWords } from './checks.ts';
import { fullShot } from './full-shot.ts';
import type { checkLook, Run } from './scene.ts';
import { renderScene, SCENE_TIMEOUT_MS } from './scene-render.ts';
import { sceneRequests } from './snapshot-requests.ts';

type Look = { theme: string; mode: string; locale: string };

/** The scene's last look as drawn: where it is and whether its media was late. */
export interface LastLook {
  look: Look;
  url: string;
  mediaWait: number | undefined;
  late: boolean;
}

/** One look's picture and findings, from a found list of its own. */
export interface LookEvidence {
  picture: Buffer;
  problems: PrototypeProblem[];
  late: boolean;
}

/** The page as it shows `last` now: its picture and the findings `check` gives on it. */
export async function lookEvidence(
  page: Page,
  last: LastLook,
  run: Run,
  scene: Scene,
  check: typeof checkLook,
): Promise<LookEvidence> {
  const out = await mkdtemp(join(tmpdir(), 'ape-look-check-'));
  try {
    const found = {
      scene,
      data: dataWords(scene.props),
      screenshots: {},
      cut: [],
      problems: [],
      hints: [],
      pairs: new Set<string>(),
    };
    await check(page, last.look, { ...run, out }, found);
    const path = join(out, 'look.png');
    await fullShot(page, path);
    return { picture: await readFile(path), problems: found.problems, late: last.late };
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

/** True when a fresh load of the last look, in a new context, matches the in-place evidence. */
export async function freshLoadAgrees(
  browser: Browser,
  scene: Scene,
  run: Run,
  signal: AbortSignal,
  last: LastLook,
  inPlace: LookEvidence,
  check: typeof checkLook,
): Promise<boolean> {
  const fresh = await renderScene(
    browser,
    run.frames[scene.frame],
    scene.key,
    run.sceneTimeout,
    async (page) => {
      // Requests this load makes count too: the scene's facts stay a union over every load.
      sceneRequests(page, run, scene);
      const late = await openScene(page, last.url, last.look.locale, last.mediaWait);
      return lookEvidence(page, { ...last, late }, run, scene, check);
    },
    signal,
    run,
  );
  return (
    fresh.late === inPlace.late &&
    fresh.picture.equals(inPlace.picture) &&
    isDeepStrictEqual(fresh.problems, inPlace.problems)
  );
}

/** A look drawn in place and its evidence, to be compared with a fresh load. */
export type SceneCheck = { last: LastLook; evidence: LookEvidence };

/**
 * Every check agrees with its fresh load, within the time the draw left of the scene timeout.
 * An error other than an abort (a timeout, a page that failed) counts as a disagreement.
 */
export async function freshLoadsAgree(
  browser: Browser,
  scene: Scene,
  run: Run,
  signal: AbortSignal,
  checks: readonly SceneCheck[],
  started: number,
  check: typeof checkLook,
) {
  const deadline = started + (run.sceneTimeout ?? SCENE_TIMEOUT_MS);
  for (const { last, evidence } of checks) {
    const left = deadline - performance.now();
    if (left <= 0) return false;
    try {
      const fresh = { ...run, sceneTimeout: left };
      if (!(await freshLoadAgrees(browser, scene, fresh, signal, last, evidence, check)))
        return false;
    } catch {
      signal.throwIfAborted();
      return false;
    }
  }
  return true;
}
