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
import type { LoadFailure } from './scene-errors.ts';
import { renderScene, requireNoErrorOverlay } from './scene-render.ts';
import type { SnapshotProgress } from './snapshot-progress.ts';
import { type SceneRequestFacts, sceneRequests } from './snapshot-requests.ts';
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
  hasAsset?: ((scene: Scene, url: URL) => boolean) | undefined;
  saveScene?: SnapshotProgress['draw'] | undefined;
  /** The first full-run scene on each surface, even when that scene has already finished. */
  warmScenes?: ReadonlySet<string> | undefined;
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
      if (run.requests) sceneRequests(page, run, scene);
      const look = { theme: run.product, mode: 'light', locale: run.first };
      await openScene(page, sceneUrl(run.urls[scene.surface], scene.key, look), run.first);
    },
    signal,
    run,
  );
}

/** One scene in every theme, mode and language: its screenshots and its problems. */
export async function snapScene(browser: Browser, scene: Scene, run: Run, signal: AbortSignal) {
  return renderScene(
    browser,
    run.frames[scene.frame],
    scene.key,
    run.sceneTimeout,
    async (page, advise) => {
      const requests = sceneRequests(page, run, scene);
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
      for (const theme of run.looks) {
        for (const mode of Object.keys(theme.color)) {
          for (const locale of run.locales) {
            const look = { theme: theme.key, mode, locale };
            if (
              run.photosOnly &&
              !(locale === run.first && photographed(theme.key, mode, run.product))
            )
              continue;
            const url = sceneUrl(run.urls[scene.surface], scene.key, look);
            if (await openScene(page, url, locale, late.length ? LATE_WAIT : undefined))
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
            if (theme === declared) {
              const details = await advise(
                async (timeLeft) => (await watchFonts(page, scene.key, theme)?.(timeLeft)) ?? [],
              );
              if (!details) found.hints.length = 0;
              else
                for (const detail of details)
                  found.hints.push({ scene: scene.key, ...look, detail });
            }
            await requireNoErrorOverlay(page);
          }
        }
      }
      const { screenshots, cut, problems } = found;
      return { screenshots, cut, problems, hints: [...found.hints, ...late], ...requests };
    },
    signal,
    run,
  );
}

/** The scene page as it shows one look: photographed when it is reviewed, and checked. */
async function checkLook(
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
