import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { checkTheme } from '@buffcore/tokens';
import { HOST_GIT_MAX_BUFFER } from '../safe-git.ts';
import { t } from './messages.ts';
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
  stagePreviousFiles,
} from './snapshot-completion.ts';
import { identicalProblems } from './snapshot-identical.ts';
import type { SnapshotInputs } from './snapshot-inputs.ts';
import type { SnapshotProgress } from './snapshot-progress.ts';
import { reuseScenes, sceneFacts } from './snapshot-reuse.ts';
import { snapAll } from './snapshot-runner.ts';
import { hashShots, type ReportScene } from './snapshot-shots.ts';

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
  const { scenes, problems, hints } = await collectScenes(
    run,
    picked,
    draw,
    kept,
    inputs?.fingerprints,
  );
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
    scenes,
    problems,
    ...(hints.length ? { hints } : {}),
  };
  const reuseReport = draw.reuse?.ancestor?.ref ?? previous?.report?.reuseReport;
  if (reuseReport && scenes.some((scene) => scene.reusedFrom)) report.reuseReport = reuseReport;
  if (inputs?.fingerprints.size && !(await inputs.same()))
    throw new SnapshotCheckoutChanged(run.commit, run.commit);
  await options.beforeReport?.();
  await writeReport(run.out, report, run.checkCheckout);
  for (const [name, value] of Object.entries(options.artifacts ?? {}))
    await writeFile(join(run.out, name), `${JSON.stringify(value, null, 2)}\n`);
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
  const reuse =
    options.scene === undefined && inputs?.fingerprints.size && options.root
      ? await reuseScenes(options.root, run, picked, remaining, inputs.fingerprints)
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
    return { reuse, results: new Map<string, SceneResult>() };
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
  return { reuse, results: new Map(order.map(({ key }, i) => [key, snapped[i]])) };
}

async function collectScenes(
  run: Run,
  picked: readonly Scene[],
  { reuse, results }: Awaited<ReturnType<typeof drawResults>>,
  kept: ReturnType<typeof keptScenes>,
  fingerprints: SnapshotInputs['fingerprints'] | undefined,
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
    if (typeof result.apiCalls === 'boolean') scene.apiCalls = result.apiCalls;
    if (result.retried) scene.retried = true;
    if (result.retryError) scene.retryError = result.retryError;
    if (result.loadFailure) scene.loadFailure = result.loadFailure;
    if (result.scriptError) scene.scriptError = result.scriptError;
    const hashes = await hashShots(run.out, run.commit, scene);
    if (hashes) scene.screenshotHashes = hashes;
    const fingerprint = fingerprints?.get(key);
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
