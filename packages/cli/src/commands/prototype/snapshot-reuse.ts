import { join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { t } from './messages.ts';
import { type GitRead, type SnapshotReport, snapshotsDir } from './report.ts';
import type { Run } from './scene.ts';
import { type Ancestor, findAncestor, readAncestor } from './snapshot-ancestor.ts';
import { sha256Pattern } from './snapshot-hashes.ts';
import { covers, drawnLooks, type Matrix } from './snapshot-matrix.ts';
import { shotSources } from './snapshot-shared-shots.ts';
import { boundShots, copyShots, type ReportScene, shotStem, shotsMatch } from './snapshot-shots.ts';
import { lookKey, photographed } from './snapshot-themes.ts';
import { UnfinishedSnapshot } from './snapshot-trust.ts';

/** Report-level findings are run again against the mixed set of scenes. */
export const sceneFacts = (report: SnapshotReport, key: string) => ({
  problems: report.problems.filter((p) => p.scene === key && p.check !== 'identical'),
  hints: report.hints?.filter((hint) => hint.scene === key) ?? [],
});

const eligible = (scene: ReportScene | undefined, fingerprint: string | undefined) =>
  !!scene &&
  scene.apiCalls === false &&
  !!fingerprint &&
  sha256Pattern.test(fingerprint) &&
  scene.fingerprint === fingerprint;

/** The looks a scene drawn in `matrix` was photographed in. */
const photoLooks = (run: Run, matrix: Matrix | undefined) => [
  ...new Set(
    drawnLooks({ ...run, matrix })
      .filter(({ theme, mode }) => photographed(theme.key, mode, run.product))
      .map(({ theme, mode }) => lookKey(theme.key, mode)),
  ),
];

function copiedScene(scene: ReportScene, commit: string, from: string): ReportScene {
  const copied = {
    ...scene,
    screenshots: Object.fromEntries(
      Object.entries(scene.screenshots).map(([look, path]) => [
        look,
        commit + path.slice(from.length),
      ]),
    ),
    reusedFrom: from,
  };
  delete copied.retried;
  delete copied.retryError;
  return copied;
}

export async function reuseScenes(
  root: string,
  run: Run,
  picked: readonly Scene[],
  remaining: readonly Scene[],
  candidates: ReadonlyMap<string, string>,
) {
  const scenes = new Map<string, ReportScene>();
  const ancestor = candidates.size && remaining.length ? findAncestor(root, run.commit) : undefined;
  if (!ancestor) return { scenes, ancestor };
  const from = ancestor.report.commit;
  const old = new Map(ancestor.report.scenes.map((scene) => [scene.key, scene]));
  const sources = shotSources(root, from, ancestor.hash);
  const stems = picked.map((scene) => shotStem(scene.key).toLowerCase());
  for (const scene of remaining) {
    // A scene the selector picked is drawn again, never copied.
    if (run.redraw?.has(scene.key)) continue;
    const candidate = old.get(scene.key);
    if (!candidate || !eligible(candidate, candidates.get(scene.key))) continue;
    // A floor scene serves a floor run only; a full one serves either.
    if (!covers(candidate.matrix, run.matrix)) continue;
    const looks = photoLooks(run, candidate.matrix ?? 'full');
    if (
      candidate.title !== scene.title ||
      candidate.surface !== scene.surface ||
      candidate.frame !== scene.frame ||
      stems.filter((stem) => stem === shotStem(scene.key).toLowerCase()).length !== 1
    )
      continue;
    if (sceneFacts(ancestor.report, scene.key).problems.some((p) => p.check === 'render')) continue;
    const shots = boundShots(from, candidate);
    if (
      !shots ||
      shots.length !== looks.length ||
      !looks.every((look) => Object.hasOwn(candidate.screenshots, look))
    )
      continue;
    for (const folder of sources) {
      if (!(await copyShots(folder, run.out, shots))) continue;
      scenes.set(scene.key, copiedScene(candidate, run.commit, from));
      break;
    }
  }
  return { scenes, ancestor };
}

/** Recheck the committed facts and the copied local bytes before recording or signing a mixed report. */
export function requireReusedScenes(
  root: string,
  report: SnapshotReport,
  local: boolean,
  read?: GitRead,
): void {
  const reused = Array.isArray(report.scenes)
    ? report.scenes.filter((scene) => scene?.reusedFrom !== undefined)
    : [];
  if (!reused.length && report.reuseReport === undefined) return;
  try {
    const from = reused[0]?.reusedFrom;
    if (!from || !report.reuseReport || reused.some((scene) => scene.reusedFrom !== from))
      throw new Error();
    const ancestor = readAncestor(root, report.commit, report.reuseReport, from, read);
    const originals = new Map(ancestor.report.scenes.map((scene) => [scene.key, scene]));
    for (const scene of reused)
      verifyScene(root, report, ancestor, scene, originals.get(scene.key), local);
  } catch {
    throw new UnfinishedSnapshot(t('prototype.unfinishedSnapshot'));
  }
}

function verifyScene(
  root: string,
  report: SnapshotReport,
  ancestor: Ancestor,
  scene: ReportScene,
  original: ReportScene | undefined,
  local: boolean,
): void {
  const from = ancestor.report.commit;
  if (!original || !eligible(original, scene.fingerprint) || scene.apiCalls !== false)
    throw new Error();
  const shots = boundShots(report.commit, scene);
  if (!shots || !boundShots(from, original)) throw new Error();
  if (JSON.stringify(copiedScene(original, report.commit, from)) !== JSON.stringify(scene))
    throw new Error();
  if (
    JSON.stringify(sceneFacts(ancestor.report, scene.key)) !==
    JSON.stringify(sceneFacts(report, scene.key))
  )
    throw new Error();
  if (local && !shotsMatch(join(snapshotsDir(root), report.commit), shots)) throw new Error();
}
