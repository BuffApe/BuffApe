// The snapshot: every scene (or one) in every theme, mode and language, checked and screenshotted,
// from the development servers that are running; or a committed report's screenshots made again.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene, type Scenes, SURFACES } from '@buffcore/config';
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { browserSession } from './browser.ts';
import { intlWords } from './checks.ts';
import { locale } from './messages.ts';
import { renderRetries, type SnapshotReport } from './report.ts';
import type { Run } from './scene.ts';
import { pickScenes, type SceneSelection } from './scene-selection.ts';
import { previousSnapshot } from './snapshot-completion.ts';
import { snapshotInputs } from './snapshot-inputs.ts';
import {
  type SnapshotProgress,
  type SnapshotProgressSource,
  withSnapshotProgress,
} from './snapshot-progress.ts';
import { writeSnapshot } from './snapshot-report.ts';
import { snapAll } from './snapshot-runner.ts';
import { inSnapshotFolder, recoverForRun, recoverSnapshots } from './snapshot-storage.ts';
import { themesOf } from './snapshot-themes.ts';

export { pickScenes } from './scene-selection.ts';
export { snapAll } from './snapshot-runner.ts';
export { themesOf } from './snapshot-themes.ts';

export interface SnapshotOptions {
  scenes: Scenes;
  /** The product's languages, its first the default. */
  locales: readonly string[];
  /** Each frame's size (`frameSizes` of the product); unset, the presets. */
  frames?: Run['frames'] | undefined;
  urls: Run['urls'];
  commit: string;
  /** `prototype/snapshots/`: the screenshots go in `<commit>/` there. */
  dir: string;
  /** Scene keys or prefix patterns to snapshot; undefined selects every scene. */
  scene?: SceneSelection | undefined;
  sceneTimeout?: number | undefined;
  root?: string | undefined;
  checkCheckout?: (() => void) | undefined;
  /** Asked once, just before `report.json` is written; a throw fails the run. */
  beforeReport?: (() => Promise<void>) | undefined;
  /** Full command runs can keep finished scenes for the same source and inputs. */
  progress?: SnapshotProgressSource | undefined;
  prepare?: ((scenes: readonly Scene[]) => Promise<void>) | undefined;
  /** The design system's hash, for the report. */
  design?: string | undefined;
  /**
   * Whether the checkout holds unsaved work, asked once the scenes are drawn: the report says so (a
   * version records only `false`). Not asked means unsaved.
   */
  dirty?: (() => boolean) | undefined;
  /** Private studio child identity, also used by its parent to clean up after termination. */
  runId?: string | undefined;
  /** The command's data and design, published with the completed report and screenshots. */
  artifacts?: Record<string, unknown>;
  /** A linked worktree's run draws against a stand-in API: the report says so. */
  api?: 'stand-in' | undefined;
  serverExit?: Run['serverExit'];
  onFallback?: Run['onFallback'];
  /** Scene pages open at once (`--pages`); undefined is `pagesFor` the cores and the free memory. */
  pages?: number | undefined;
  /** Keys of the scenes drawn before the others (the change's own); the report keeps its order. */
  ownScenes?: ReadonlySet<string> | undefined;
  /** The environment the fingerprint reads public values from; a linked run's own, else the process's. */
  environment?: NodeJS.ProcessEnv | undefined;
}

/** What every scene of one snapshot shares. */
function runOf(options: SnapshotOptions): Run {
  const { scenes, urls, commit } = options;
  const locales = [...new Set([...options.locales, ...PSEUDO_LOCALES])];
  const looks = themesOf(scenes.theme);
  return {
    root: options.root ?? resolve(options.dir, '../..'),
    sceneTimeout: options.sceneTimeout,
    checkCheckout: options.checkCheckout,
    looks,
    frames: options.frames ?? FRAME_SIZES,
    product: (scenes.theme ?? looks[0])?.key ?? '',
    fontTheme: scenes.theme?.key,
    locales,
    first: options.locales[0] ?? 'en',
    intl: intlWords(locales),
    urls,
    commit,
    out: join(options.dir, commit),
    serverExit: options.serverExit,
    onFallback: options.onFallback,
  };
}

/**
 * Check each scene (or the one `options.scene` names) in every theme, mode and language,
 * pseudo-locales included, and screenshot it in the first language: each theme in light mode,
 * and the product's theme (else the first starter theme) in dark mode too. A snapshot of every
 * scene also checks each theme's tokens. Writes the screenshots and `report.json` to
 * `<dir>/<commit>/`: every scene's replace what was there; one scene's (`--scene`) replace only
 * that scene's entries and screenshots in the report already there.
 */
export async function takeSnapshot(options: SnapshotOptions): Promise<SnapshotReport> {
  recoverForRun(options.dir);
  const picked = pickScenes(options.scenes, options.scene);
  const run = runOf(options);
  return writeRun(options, run, picked);
}

async function writeRun(options: SnapshotOptions, run: Run, picked: readonly Scene[]) {
  const previous = options.scene === undefined ? undefined : await previousSnapshot(run.out);
  const prior = previous?.report;
  // Completing a failed full run needs all its inputs. Other selections only walk their surfaces.
  const canComplete =
    !!prior?.inputsFingerprint && prior.scene === undefined && prior.problems.length > 0;
  let session: ReturnType<typeof browserSession> | undefined;
  const browserVersion = async () => {
    session ??= browserSession();
    return (await session.get()).version();
  };
  try {
    const inputs = options.root
      ? await snapshotInputs(
          options.root,
          canComplete ? options.scenes.scenes : picked,
          run,
          browserVersion,
          options.design,
          options.environment,
        )
      : undefined;
    const write = (remaining: readonly Scene[], progress?: SnapshotProgress) =>
      inSnapshotFolder(
        options.dir,
        options.commit,
        options.runId,
        (out) =>
          writeSnapshot(
            options,
            { ...run, out, saveScene: progress?.draw, session, hasAsset: inputs?.hasAsset },
            picked,
            remaining,
            progress,
            inputs,
            previous,
          ),
        () => {
          progress?.check();
          run.checkCheckout?.();
          previous?.check();
        },
      );
    if (previous || !options.progress) return await write(picked);
    return await withSnapshotProgress(
      options.progress,
      async () => {
        return [
          picked,
          picked.map(({ surface, frame }) => [surface, run.frames[frame]]),
          picked.length ? await browserVersion() : null,
          run.looks,
          run.fontTheme,
          options.locales,
          SURFACES,
          options.design,
          options.artifacts?.['data.json'],
          options.sceneTimeout,
          locale(),
          [...(inputs?.fingerprints ?? [])],
        ];
      },
      picked,
      run.commit,
      write,
    );
  } finally {
    await session?.close();
  }
}

/**
 * Make a committed report's screenshots again, from the commit checked out: only the looks it
 * photographs, without the checks, into the report's own folder; `report.json` stays as it is.
 * A scene the report holds that `scenes` no longer has is left out. Returns the paths made.
 */
export async function remakeScreenshots(options: SnapshotOptions & { report: SnapshotReport }) {
  recoverSnapshots(options.dir);
  const { report } = options;
  const keys = new Set(report.scenes.map((s) => s.key));
  const picked = pickScenes(options.scenes, options.scene).filter((s) => keys.has(s.key));
  const run = { ...runOf({ ...options, commit: report.commit }), photosOnly: true };
  await mkdir(run.out, { recursive: true });
  const snapped = await snapAll(picked, run, undefined, { pages: options.pages });
  return {
    screenshots: snapped.flatMap((s) => Object.values(s.screenshots)),
    retried: picked.filter((_, i) => snapped[i]?.retried).map((scene) => scene.key),
    renderRetried: renderRetries(
      picked.map(({ key }, i) => ({ key, retryError: snapped[i]?.retryError })),
    ),
    cut: picked.filter((_, i) => snapped[i]?.cut?.length).map((s) => s.key),
    problems: snapped.flatMap((s) => s.problems),
    loadFailures: picked.flatMap(({ key }, i) => {
      const failure = snapped[i]?.loadFailure;
      return failure ? [{ scene: key, ...failure }] : [];
    }),
    scriptErrors: picked.flatMap(({ key }, i) => {
      const failure = snapped[i]?.scriptError;
      return failure ? [{ scene: key, ...failure }] : [];
    }),
  };
}
