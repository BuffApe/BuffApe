// One scene of a snapshot: opened in every theme, mode and language, checked in each, and
// screenshotted in the looks a person reviews.
import { join } from 'node:path';
import { type Frame, type FrameSize, type Scene, type Surface, sceneUrl } from '@buffcore/config';
import type { PrototypeProblem } from '@buffcore/contracts/prototype';
import { setAsideWords, type Theme } from '@buffcore/tokens';
import type { Browser, Page } from 'playwright-core';
import { type browserSession, openScene, PageLoadError, pageGone } from './browser.ts';
import { clippedEdges, dataWords, pageProblems } from './checks.ts';
import { watchFonts } from './fonts.ts';
import { fullShot } from './full-shot.ts';
import { measure } from './measure.ts';
import { MEDIA_WAIT } from './media-ready.ts';
import { t } from './messages.ts';
import { describe, readText } from './readable.ts';
import type { SnapshotHint } from './report.ts';
import { freshLoadsAgree, type LastLook, lookEvidence, type SceneCheck } from './scene-check.ts';
import type { LoadFailure } from './scene-errors.ts';
import { addLayoutHints } from './scene-layout.ts';
import { type FallbackCounter, LookMoveFailed, sceneLookLoader } from './scene-look.ts';
import { renderScene, requireNoErrorOverlay, SceneTimeoutError } from './scene-render.ts';
import type { SelectorRecord } from './selector.ts';
import { drawnLooks, type Matrix, type MatrixReason } from './snapshot-matrix.ts';
import type { SnapshotProgress } from './snapshot-progress.ts';
import {
  type RequestCoverage,
  type SceneRequestFacts,
  sceneRequests,
  settleRequests,
} from './snapshot-requests.ts';
import { shotName } from './snapshot-shots.ts';
import { lookKey, photographed } from './snapshot-themes.ts';

export { lookKey, photographed };

/** What every scene of one snapshot shares. */
export interface Run {
  root?: string;
  sceneTimeout?: number | undefined;
  checkCheckout?: (() => void) | undefined;
  looks: readonly Theme[];
  /** Each frame's size: the presets, with the product's own desktop frame (`frameSizes`). */
  frames: Record<Frame, FrameSize>;
  /** The theme also photographed in dark mode: the product's. */
  product: string;
  /** The declared theme. Implicit starter looks carry no font requirement. */
  fontTheme?: string | undefined;
  locales: readonly string[];
  /** The product's first language: screenshots are in it. */
  first: string;
  intl: ReadonlySet<string>;
  urls: Record<Surface, string> & Partial<Record<string, string>>;
  commit: string;
  /** Where this snapshot's files go: `prototype/snapshots/<commit>/`. */
  out: string;
  session?: ReturnType<typeof browserSession> | undefined;
  requests?: SceneRequestFacts;
  onFallback?: FallbackCounter | undefined;
  coversRequest?: RequestCoverage | undefined;
  saveScene?: SnapshotProgress['draw'] | undefined;
  /** The first full-run scene on each surface, even when that scene has already finished. */
  warmScenes?: ReadonlySet<string> | undefined;
  /** The looks drawn (`snapshot-matrix.ts`); unset, the full matrix. */
  matrix?: Matrix | undefined;
  /** Why, and the shared inputs of the last full report, for `report.json`. */
  matrixReason?: MatrixReason | undefined;
  fullInputs?: string | undefined;
  /** The selector (S3c): its record, the scenes it drew again and the looks it added, by scene. */
  selector?: SelectorRecord | undefined;
  redraw?: ReadonlySet<string> | undefined;
  extraLooks?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  /** The floor's languages after the first, by scene: those whose catalog changed (LS1). */
  changedLocales?: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  /** Only the screenshots, no checks: `--remake` making a committed report's screenshots again. */
  photosOnly?: boolean;
  /** How a server the run started itself ended, if it has: read before `.ape/dev.json`. */
  serverExit?: ((server: string) => { code?: number; signal?: string } | undefined) | undefined;
}

export type SceneResult = Awaited<ReturnType<typeof snapScene>> & {
  retried?: true;
  /** The first render error's safe line, when that is why the scene drew again. */
  retryError?: string;
  /** Redacted browser or bundler evidence for a scene that could not load. */
  loadFailure?: LoadFailure;
  /** A page exception's source and first line; it is not evidence of a load failure. */
  scriptError?: LoadFailure;
};

/** How long a scene's later looks wait for fonts and pictures once one look ran out of time. */
const LATE_WAIT = 1_000;

/** What one scene gathers as it goes. */
interface Found {
  scene: Scene;
  data: Set<string>;
  screenshots: Record<string, string>;
  /** The looks whose shot was cut at the height cap. */
  cut: string[];
  problems: PrototypeProblem[];
  hints: SnapshotHint[];
  /** Layout hints (`scene-layout.ts`), apart from the font advice a late scene drops. */
  layout?: SnapshotHint[];
  /** The color pairs already reported, by theme and mode. */
  pairs: Set<string>;
}

/** Open the first look so the surface can finish its cold build. */
export async function warmSurface(browser: Browser, scene: Scene, run: Run, signal: AbortSignal) {
  await renderScene(
    browser,
    run.frames[scene.frame],
    scene.key,
    run.sceneTimeout,
    async (page) => {
      const requests = run.requests && sceneRequests(page, run, scene);
      const look = { theme: run.product, mode: 'light', locale: run.first };
      await openScene(page, sceneUrl(run.urls[scene.surface], scene.key, look), run.first);
      await requests?.finish();
    },
    signal,
    run,
  );
}

/** The facts a scene attempt has drawn with: a second attempt (a retry) is not tracked. */
const attempts = new WeakSet<SceneRequestFacts>();

/** One scene in every theme, mode and language: its screenshots and its problems. */
export async function snapScene(browser: Browser, scene: Scene, run: Run, signal: AbortSignal) {
  const requests = run.requests ?? { apiCalls: false, untrackedRequests: false };
  if (attempts.has(requests)) requests.untrackedRequests = true;
  attempts.add(requests);
  const attempt = { ...run, requests };
  let moved = false;
  let started = performance.now();
  let result: Awaited<ReturnType<typeof drawScene>>;
  try {
    result = await drawScene(browser, scene, attempt, signal, () => {
      moved = true;
    });
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof LookMoveFailed) && (!moved || error instanceof SceneTimeoutError))
      throw error;
    // The failed document may have changed storage or cookies. Replay the scene in a new
    // context so its earlier full loads establish the same state as a run using only goto.
    run.onFallback?.('scene');
    started = performance.now();
    result = await drawScene(browser, scene, attempt, signal);
  }
  const { checks, ...drawn } = result;
  if (!(await freshLoadsAgree(browser, scene, attempt, signal, checks, started, checkLook))) {
    // Something an earlier look left behind changed a checked one: draw every look fresh.
    run.onFallback?.('scene');
    const { checks: _, ...fresh } = await drawScene(browser, scene, attempt, signal);
    await settleRequests(requests);
    return { ...fresh, ...requests };
  }
  // Every load's requests, check loads included, are checked against the scene's fingerprint.
  await settleRequests(requests);
  return { ...drawn, ...requests };
}

function drawScene(
  browser: Browser,
  scene: Scene,
  run: Run,
  signal: AbortSignal,
  onMove?: () => void,
) {
  return renderScene(
    browser,
    run.frames[scene.frame],
    scene.key,
    run.sceneTimeout,
    async (page, advise) => {
      const requests = sceneRequests(page, run, scene);
      let moves = 0;
      const show = sceneLookLoader(page, onMove && run.onFallback, Boolean(onMove), () => {
        moves++;
        onMove?.();
      });
      let last: LastLook | undefined;
      // The last photographed look drawn in place: its saved picture is checked as well.
      let photo: SceneCheck | undefined;
      const found: Found = {
        scene,
        data: dataWords(scene.props),
        screenshots: {},
        cut: [],
        problems: [],
        hints: [],
        pairs: new Set(),
      };
      // A font or picture still loading is noted once; the scene's other looks wait a second.
      const late: SnapshotHint[] = [];
      const declared = run.photosOnly
        ? undefined
        : run.looks.find((theme) => theme.key === run.fontTheme);
      for (const { theme, mode, locale } of drawnLooks(run, scene.key)) {
        const look = { theme: theme.key, mode, locale };
        if (run.photosOnly && !(locale === run.first && photographed(theme.key, mode, run.product)))
          continue;
        const url = sceneUrl(run.urls[scene.surface], scene.key, look);
        const mediaWait = late.length ? LATE_WAIT : undefined;
        const before = moves;
        requests.look();
        const lateNow = await show(url, locale, mediaWait);
        last = { look, url, mediaWait, late: lateNow };
        const photoMoved =
          moves > before && locale === run.first && photographed(theme.key, mode, run.product);
        if (lateNow)
          if (!late.length)
            late.push({
              scene: scene.key,
              ...look,
              detail: t('prototype.mediaLate', {
                scene: scene.key,
                seconds: MEDIA_WAIT / 1000,
              }),
            });
        await checkLook(page, look, run, found).catch((error: unknown) => {
          throw pageGone(error) ? new PageLoadError(String(error), { cause: error }) : error;
        });
        if (photoMoved)
          photo = { last, evidence: await lookEvidence(page, last, run, scene, checkLook) };
        if (theme === declared) {
          const details = await advise(
            async (timeLeft) => (await watchFonts(page, scene.key, theme)?.(timeLeft)) ?? [],
          );
          if (!details) found.hints.length = 0;
          else
            for (const detail of details) found.hints.push({ scene: scene.key, ...look, detail });
        }
        await requireNoErrorOverlay(page);
      }
      const { screenshots, cut, problems } = found;
      // A scene with a look moved in place proves its last look against a fresh load, and its
      // last photographed moved look when that is another one.
      const checks: SceneCheck[] = [];
      if (moves > 0 && last) {
        checks.push({ last, evidence: await lookEvidence(page, last, run, scene, checkLook) });
        if (photo && photo.last !== last) checks.push(photo);
      }
      const hints = [...found.hints, ...(found.layout ?? []), ...late];
      return { screenshots, cut, problems, hints, checks };
    },
    signal,
    run,
  );
}

/** The scene page as it shows one look: photographed when it is reviewed, and checked. */
export async function checkLook(
  page: Page,
  look: { theme: string; mode: string; locale: string },
  run: Run,
  found: Found,
) {
  await requireNoErrorOverlay(page);
  const { theme, mode, locale } = look;
  const scene = found.scene.key;
  if (locale === run.first && photographed(theme, mode, run.product)) {
    const key = lookKey(theme, mode);
    const file = shotName(scene, key);
    // The whole page, finished and not mid-animation.
    if (await fullShot(page, join(run.out, file))) found.cut.push(key);
    found.screenshots[key] = `${run.commit}/${file}`;
  }
  if (run.photosOnly) return;
  const measured = await page.evaluate(measure);
  // Translation, clipping and touch targets don't change with the mode: checked in light.
  if (mode === 'light') {
    const { surface } = found.scene;
    const where = { surface, locale, first: run.first, data: found.data, intl: run.intl };
    for (const [check, detail] of pageProblems(measured, where))
      found.problems.push({ check, scene, theme, locale, detail });
    // Layout doesn't change with the mode either; measured in the first language.
    found.layout ??= [];
    const shown = run.looks.find((t) => t.key === theme);
    if (locale === run.first) await addLayoutHints(page, found.scene, shown, look, found.layout);
  }
  // A theme can change a box's size, so what sticks out is looked for in every mode.
  for (const detail of clippedEdges(measured.edges))
    found.problems.push({ check: 'clipped', scene, theme, mode, locale, detail });
  // Each color pair once per theme and mode, in the first language that shows it.
  const words = run.looks.find((t) => t.key === theme);
  for (const text of await readText(page, words && setAsideWords(words, mode))) {
    const pair = `${theme} ${mode} ${text.color} ${text.background} ${text.needs}`;
    if (found.pairs.has(pair)) continue;
    found.pairs.add(pair);
    found.problems.push({ check: 'contrast', scene, theme, mode, locale, detail: describe(text) });
  }
}
