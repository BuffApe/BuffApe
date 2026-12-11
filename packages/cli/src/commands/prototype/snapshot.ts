// The snapshot: every scene (or one) in its matrix's looks, checked and screenshotted,
// from the development servers that are running; or a committed report's screenshots made again.
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene, type Scenes, SURFACES } from '@buffcore/config';
import { checkTheme } from '@buffcore/tokens';
import { browserSession } from './browser.ts';
import { intlWords } from './checks.ts';
import { locale } from './messages.ts';
import { renderRetries, type SnapshotReport } from './report.ts';
import type { Run } from './scene.ts';
import { pickScenes, type SceneSelection } from './scene-selection.ts';
import { afterFullRun, type Selector, selectForRun } from './selector-run.ts';
import { sceneCheckFiles } from './snapshot-check-files.ts';
import { previousSnapshot } from './snapshot-completion.ts';
import { sceneData, sha256 } from './snapshot-hashes.ts';
import { snapshotInputs } from './snapshot-inputs.ts';
import { floorLanguages } from './snapshot-languages.ts';
import { fullLocales, runLocales, runMatrix } from './snapshot-matrix.ts';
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
  /** `--full`: every theme, mode and pseudo-locale; else the floor unless a shared input changed. */
  full?: boolean | undefined;
  /** The selector (S3c): the CLI passes its real turns, a test a fake; unset, none is asked. */
  selector?: Selector | undefined;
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
  const locales = runLocales(options.locales);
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
 * Check each scene (or the one `options.scene` names) in its matrix's looks (`drawnLooks`),
 * and screenshot it in the first language: each theme in light mode,
 * and the product's theme (else the first starter theme) in dark mode too. A snapshot of every
 * scene also checks each theme's tokens. Writes the screenshots and `report.json` to
 * `<dir>/<commit>/`: every scene's replace what was there; one scene's (`--scene`) replace only
 * that scene's entries and screenshots in the report already there.
 */
export async function takeSnapshot(options: SnapshotOptions): Promise<SnapshotReport> {
  recoverForRun(options.dir);
  const picked = pickScenes(options.scenes, options.scene);
  const run = runOf(options);
  const report = await writeRun(options, run, picked);
  if (options.scene === undefined) afterFullRun(options, report);
  return report;
}

/** The code that draws and checks a scene (S1's in-place looks included), even for a scene with no fingerprint. */
async function drawingCode() {
  const bytes = await Promise.all(sceneCheckFiles().map((file) => readFile(file)));
  return sha256(JSON.stringify(bytes.map((data) => sha256(data))));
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
    // The floor, or the full matrix (S3b); the inputs above don't depend on which.
    const { base, ...matrix } = runMatrix(
      options.full,
      inputs?.parts?.(),
      options.root,
      run.commit,
    );
    Object.assign(run, matrix);
    // A full run with no last report has nothing to compare: its sample alone, never every language.
    if (run.matrix === 'floor' || base)
      run.changedLocales = floorLanguages(picked, options.locales, options.root, base, inputs);
    // Before drawing: the selector's picks join the floor (S3c).
    await selectForRun(options, run);
    if (options.scene !== undefined || !run.looks.some((theme) => checkTheme(theme).length))
      await inputs?.prepare(options.prepare);
    const write = (remaining: readonly Scene[], progress?: SnapshotProgress) =>
      inSnapshotFolder(
        options.dir,
        options.commit,
        options.runId,
        (out) =>
          writeSnapshot(
            options,
            {
              ...run,
              out,
              saveScene: progress?.draw,
              session,
              coversRequest: inputs?.coversRequest,
            },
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
    // Without the inputs every picture shares (public values, settings, tools), nothing is kept.
    // The studio can issue review proof: its pictures come from this run or a committed ancestor.
    if (!options.progress || !inputs?.shared || options.runId) return await write(picked);
    // `--scene` keeps a journal too: a scene's entry serves any run of the same source that draws it.
    const all = options.scenes.scenes;
    return await withSnapshotProgress(
      options.progress,
      async () => {
        return [
          // Each picked scene's own definition is bound to its entry; other scenes only by name.
          all.map(({ key, surface, frame }) => [key, surface, run.frames[frame]]),
          picked.length ? await browserVersion() : null,
          run.looks,
          run.redraw?.size || run.extraLooks?.size || run.changedLocales?.size
            ? [
                run.matrix,
                [...(run.redraw ?? [])],
                [...(run.extraLooks ?? [])].map(([k, v]) => [k, [...v]]),
                ...(run.changedLocales?.size
                  ? [[...run.changedLocales].map(([k, v]) => [k, [...v]])]
                  : []),
              ]
            : run.matrix,
          // A full run's sample is picked by the commit: a kept entry serves the same sample only.
          run.matrix === 'floor' ? null : fullLocales(run.locales, run.commit),
          run.fontTheme,
          options.locales,
          SURFACES,
          options.design,
          options.artifacts?.['data.json'],
          options.sceneTimeout,
          locale(),
          await drawingCode(),
          inputs?.shared ?? null,
        ];
      },
      {
        all,
        picked,
        inputs: new Map(
          picked.map((scene) => [
            scene.key,
            [
              sceneData(scene),
              inputs?.surfaces?.get(scene.surface) ?? null,
              inputs?.fingerprints.get(scene.key) ?? null,
              inputs?.reuse.get(scene.key) ?? null,
            ],
          ]),
        ),
      },
      run.commit,
      write,
      () => inputs?.runtime(),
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
  // Each scene's own looks: a floor scene's, or a full one's (reused, or from an older report).
  const matrixOf = new Map(report.scenes.map((s) => [s.key, s.matrix ?? 'full']));
  const extraLooks = new Map(report.scenes.map((s) => [s.key, new Set(s.extraLooks ?? [])]));
  const scenes = pickScenes(options.scenes, options.scene).filter((s) => keys.has(s.key));
  const run = { ...runOf({ ...options, commit: report.commit }), photosOnly: true };
  await mkdir(run.out, { recursive: true });
  const picked: Scene[] = [];
  const snapped: Awaited<ReturnType<typeof snapAll>> = [];
  for (const matrix of ['floor', 'full'] as const) {
    const group = scenes.filter((scene) => matrixOf.get(scene.key) === matrix);
    if (!group.length) continue;
    picked.push(...group);
    snapped.push(
      ...(await snapAll(group, { ...run, matrix, extraLooks }, undefined, {
        pages: options.pages,
      })),
    );
  }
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
