import { existsSync } from 'node:fs';
import { lstat, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Scene } from '@buffcore/config';
import { checkTheme } from '@buffcore/tokens';
import { HOST_GIT_MAX_BUFFER } from '../safe-git.ts';
import { t } from './messages.ts';
import { withoutComments } from './milestone-tokens.ts';
import { ownFirst } from './own-scenes.ts';
import type { SnapshotReport } from './report.ts';
import type { Run, SceneResult } from './scene.ts';
import { sceneSelection } from './scene-selection.ts';
import type { SnapshotOptions } from './snapshot.ts';
import { SnapshotCheckoutChanged } from './snapshot-checkout.ts';
import {
  inputsFingerprint,
  keptScenes,
  type PreviousSnapshot,
  partialReason,
  reuseFingerprint,
  runtimeHash,
  stagePreviousFiles,
} from './snapshot-completion.ts';
import { identicalProblems } from './snapshot-identical.ts';
import type { SnapshotInputs } from './snapshot-inputs.ts';
import { leftOut } from './snapshot-matrix.ts';
import type { SnapshotProgress } from './snapshot-progress.ts';
import { reuseScenes, sceneFacts } from './snapshot-reuse.ts';
import { snapAll } from './snapshot-runner.ts';
import { hashShots, type ReportScene } from './snapshot-shots.ts';

export async function snapshotFiles(folder: string) {
  if (!existsSync(folder)) return [];
  if (!(await lstat(folder)).isDirectory()) throw new Error();
  const paths: string[] = [];
  for (const file of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (file.isDirectory()) continue;
    if (!file.isFile()) throw new Error();
    paths.push(join(file.parentPath, file.name));
  }
  return paths.sort();
}

/** Expo Router discovers these modules even though nobody imports them by name. */
export async function expoRoutes(dir: string) {
  const paths = await Promise.all(
    ['app', 'src/app'].map((folder) => snapshotFiles(join(dir, folder))),
  );
  return paths.flat().filter((file) => /\.[jt]sx?$/.test(file) && !/\+api\.[jt]sx?$/.test(file));
}

export async function appBootstrap(dir: string, read: (file: string) => Promise<Buffer>) {
  const manifest = await read(resolve(dir, 'package.json'));
  const { main } = JSON.parse(manifest.toString('utf8'));
  if (main === undefined || main === 'expo-router/entry') return;
  if (main !== 'index.ts' && main !== './index.ts') throw new Error();
  const boot = resolve(dir, main);
  const source = withoutComments((await read(boot)).toString('utf8'), false)?.trim();
  const stock = /^import ['"]\.\/src\/themes\.ts['"];?\s*import ['"]expo-router\/entry['"];?$/;
  if (!source || !stock.test(source)) throw new Error();
  return boot;
}

export async function writeSnapshot(
  options: SnapshotOptions,
  run: Run,
  picked: readonly Scene[],
  remaining: readonly Scene[],
  progress?: SnapshotProgress,
  inputs?: SnapshotInputs,
  previous?: PreviousSnapshot,
): Promise<SnapshotReport> {
  // Everything that needs no page runs first: a run that will fail on it fails before a server
  // starts. The problems are listed where they always were, after the scenes'.
  const themeProblems =
    options.scene === undefined
      ? run.looks.flatMap((theme) =>
          checkTheme(theme).map((detail) => ({
            check: 'theme' as const,
            theme: theme.key,
            detail,
          })),
        )
      : [];
  const selected = new Set(picked.map((scene) => scene.key));
  const kept = keptScenes(previous?.report, selected);
  await stagePreviousFiles(previous, run, selected);

  const draw = await drawResults(
    options,
    run,
    picked,
    remaining,
    themeProblems.length > 0,
    progress,
    inputs,
  );
  const runtime = runtimeHash(inputs, run);
  if (runtime !== draw.runtime && (draw.reuse?.scenes.size || remaining.length < picked.length))
    throw new SnapshotCheckoutChanged(run.commit, run.commit);
  const { scenes, problems, hints } = await collectScenes(run, picked, draw, kept, inputs);
  problems.push(...themeProblems);
  const all = options.scenes.scenes;
  const dirty = options.dirty?.() !== false;
  const fingerprint = inputsFingerprint(inputs, all, options.api, options.artifacts?.['data.json']);
  const selection = sceneSelection(options.scene);
  const reason =
    selection === undefined
      ? undefined
      : await partialReason(
          previous?.report,
          run,
          selected,
          all,
          { dirty, design: options.design, inputsFingerprint: fingerprint },
          inputs,
        );
  if (selection !== undefined && reason === undefined) {
    // Local completion can retain pictures for the terminal report. Only a full run can
    // supply new reuse evidence, so keep the broad binding on its locally retained entries.
    for (const scene of scenes) {
      const broad = inputs?.fingerprints.get(scene.key);
      if (!scene.reusedFrom && scene.fingerprint && broad) scene.fingerprint = broad;
    }
    const order = new Map(all.map(({ key }, index) => [key, index]));
    scenes.sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
  }
  problems.push(...(await identicalProblems(run.out, scenes, run.looks, run.product)));
  const report: SnapshotReport = {
    commit: options.commit,
    createdAt: new Date().toISOString(),
    ...(selection !== undefined && reason !== undefined
      ? { scene: selection, partialReason: t(reason) }
      : {}),
    ...(fingerprint && reason === undefined ? { inputsFingerprint: fingerprint } : {}),
    ...(options.design === undefined ? {} : { design: options.design }),
    ...(options.api === undefined ? {} : { api: options.api }),
    // Scenes kept from an earlier run count too: they may have been drawn over unsaved work.
    dirty: dirty || (!!kept?.scenes.length && previous?.report?.dirty !== false),
    themes: run.looks.map((t) => t.key),
    locales: run.locales as string[],
    matrix: run.matrix ?? 'full',
    ...(run.matrixReason ? { matrixReason: run.matrixReason } : {}),
    ...(run.fullInputs ? { fullInputs: run.fullInputs } : {}),
    ...(run.selector ? { selector: run.selector } : {}),
    scenes,
    problems,
    ...(hints.length ? { hints } : {}),
  };
  const reuseReport = draw.reuse?.ancestor?.ref ?? previous?.report?.reuseReport;
  if (reuseReport && scenes.some((scene) => scene.reusedFrom)) report.reuseReport = reuseReport;
  await options.beforeReport?.();
  await writeReport(run.out, report, run.checkCheckout);
  for (const [name, value] of Object.entries(options.artifacts ?? {}))
    await writeFile(join(run.out, name), `${JSON.stringify(value, null, 2)}\n`);
  if (inputs && (!(await inputs.same()) || runtime !== runtimeHash(inputs, run)))
    throw new SnapshotCheckoutChanged(run.commit, run.commit);
  return report;
}

async function drawResults(
  options: SnapshotOptions,
  run: Run,
  picked: readonly Scene[],
  remaining: readonly Scene[],
  themeFailed: boolean,
  progress?: SnapshotProgress,
  inputs?: SnapshotInputs,
) {
  const runtime = runtimeHash(inputs, run);
  const reuse =
    options.scene === undefined && inputs?.reuse.size && options.root
      ? await reuseScenes(
          options.root,
          run,
          picked,
          remaining,
          new Map(
            picked.flatMap((scene) => {
              const fingerprint = reuseFingerprint(inputs, scene);
              return fingerprint ? [[scene.key, fingerprint]] : [];
            }),
          ),
        )
      : undefined;
  // The change's own scenes are drawn first when the run names them; the report keeps its order.
  const own = options.ownScenes;
  const drawing = ownFirst(
    remaining.filter((scene) => !reuse?.scenes.has(scene.key)),
    own,
  );
  const uncopied = picked.filter((scene) => !reuse?.scenes.has(scene.key));
  const firstOnSurface = new Map(
    ownFirst(uncopied, own)
      .toReversed()
      .map((scene) => [scene.surface, scene.key]),
  );
  const warmScenes = new Set(firstOnSurface.values());
  if (themeFailed) {
    console.log(t('prototype.noRender'));
    return { reuse, runtime, results: new Map<string, SceneResult>(), fresh: new Set<string>() };
  }
  await options.prepare?.(drawing);
  const drawn = await snapAll(
    drawing,
    options.scene === undefined ? { ...run, warmScenes } : run,
    undefined,
    { pages: options.pages },
  );
  const order = progress ? uncopied : drawing;
  const snapped = progress ? await progress.collect(order, run) : drawn;
  // Each result belongs to the scene it was drawn for, whatever order the scenes were drawn in.
  return {
    reuse,
    runtime,
    results: new Map(order.map(({ key }, i) => [key, snapped[i]])),
    fresh: new Set(options.scene === undefined ? drawing.map(({ key }) => key) : []),
  };
}

async function collectScenes(
  run: Run,
  picked: readonly Scene[],
  { reuse, results, fresh }: Awaited<ReturnType<typeof drawResults>>,
  kept: ReturnType<typeof keptScenes>,
  inputs: SnapshotInputs | undefined,
) {
  const hints = [...(kept?.hints ?? [])];
  const problems = [...(kept?.problems ?? [])];
  const scenes = [...(kept?.scenes ?? [])];
  for (const { key, title, surface, frame } of picked) {
    const reused = reuse?.scenes.get(key);
    if (reused && reuse?.ancestor) {
      const retained = sceneFacts(reuse.ancestor.report, key);
      scenes.push(reused);
      hints.push(...retained.hints);
      problems.push(...retained.problems);
      continue;
    }
    const result = results.get(key);
    if (!result) continue;
    const scene: ReportScene = {
      key,
      title,
      surface,
      frame,
      screenshots: result.screenshots,
    };
    if (result.cut?.length) scene.cut = result.cut;
    if (run.matrix === 'floor') scene.matrix = 'floor';
    Object.assign(scene, leftOut(run, key));
    const extra = run.matrix === 'floor' ? run.extraLooks?.get(key) : undefined;
    if (extra?.size) scene.extraLooks = [...extra];
    if (typeof result.apiCalls === 'boolean') scene.apiCalls = result.apiCalls;
    if (result.retried) scene.retried = true;
    if (result.retryError) scene.retryError = result.retryError;
    if (result.loadFailure) scene.loadFailure = result.loadFailure;
    if (result.scriptError) scene.scriptError = result.scriptError;
    const hashes = await hashShots(run.out, run.commit, scene);
    if (hashes) scene.screenshotHashes = hashes;
    const candidate = fresh.has(key) && reuseFingerprint(inputs, scene);
    const fingerprint = candidate || inputs?.fingerprints.get(key);
    if (hashes && fingerprint && result.untrackedRequests === false)
      scene.fingerprint = fingerprint;
    scenes.push(scene);
    hints.push(...(result.hints ?? []));
    problems.push(...result.problems);
  }
  return { scenes, problems, hints };
}

async function writeReport(out: string, report: SnapshotReport, checkCheckout?: () => void) {
  const serialize = () => `${JSON.stringify(report, null, 2)}\n`;
  let text = serialize();
  // Record and approval read the report through Git. Hints must fit its existing read limit.
  while (report.hints?.length && Buffer.byteLength(text) >= HOST_GIT_MAX_BUFFER) {
    if (report.hints.length === 1) delete report.hints;
    else report.hints = report.hints.slice(0, Math.floor(report.hints.length / 2));
    text = serialize();
  }
  checkCheckout?.();
  await writeFile(join(out, 'report.json'), text);
}
