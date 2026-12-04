import { readFileSync } from 'node:fs';
import { copyFile, readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Scene } from '@buffcore/config';
import type { en } from './messages.en.ts';
import { t } from './messages.ts';
import type { SnapshotReport } from './report.ts';
import type { Run } from './scene.ts';
import { SnapshotCheckoutChanged } from './snapshot-checkout.ts';
import { SnapshotRefused } from './snapshot-env.ts';
import { sha256 } from './snapshot-hashes.ts';
import type { SnapshotInputs } from './snapshot-inputs.ts';
import { requireReusedScenes } from './snapshot-reuse.ts';
import { boundShots, hashShots } from './snapshot-shots.ts';
import { lookKey, photographed } from './snapshot-themes.ts';

export async function previousSnapshot(folder: string) {
  const path = join(folder, 'report.json');
  const original = await readFile(path, 'utf8').catch(() => undefined);
  const report: SnapshotReport | undefined =
    original === undefined ? undefined : JSON.parse(original);
  return {
    folder,
    report,
    check() {
      let current: string | undefined;
      try {
        current = readFileSync(path, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (current !== original) throw new SnapshotRefused(t('prototype.reportChanged'));
    },
  };
}

export type PreviousSnapshot = Awaited<ReturnType<typeof previousSnapshot>>;

export function inputsFingerprint(
  inputs: SnapshotInputs | undefined,
  scenes: readonly Scene[],
  api: SnapshotReport['api'],
  data: unknown,
) {
  if (!scenes.length || !inputs || scenes.some((scene) => !inputs.fingerprints.has(scene.key)))
    return;
  const runtime = inputs.runtime();
  return sha256(
    JSON.stringify([api, data, [...inputs.fingerprints], ...(runtime ? [runtime] : [])]),
  );
}

export function runtimeHash(inputs: SnapshotInputs | undefined, run: Run) {
  try {
    return inputs?.runtime(true);
  } catch {
    throw new SnapshotCheckoutChanged(run.commit, run.commit);
  }
}

export function reuseFingerprint(
  inputs: SnapshotInputs | undefined,
  { key, surface }: Pick<Scene, 'key' | 'surface'>,
) {
  const hash = inputs?.reuse.get(key);
  const runtime = inputs?.runtime(false, surface);
  return hash && runtime ? sha256(JSON.stringify([hash, runtime])) : hash;
}

export function keptScenes(report: SnapshotReport | undefined, selected: ReadonlySet<string>) {
  if (!report) return;
  return {
    scenes: report.scenes.filter((s) => !selected.has(s.key)),
    problems: report.problems.filter(
      (p) => p.check !== 'identical' && (!p.scene || !selected.has(p.scene)),
    ),
    hints: report.hints?.filter((hint) => !selected.has(hint.scene)),
  };
}

/** Carry over the existing files other than the report and the pictures being replaced. */
export async function stagePreviousFiles(
  previous: PreviousSnapshot | undefined,
  run: Run,
  selected: ReadonlySet<string>,
) {
  if (!previous?.report) return;
  const replaced = new Set(['report.json']);
  for (const scene of previous.report.scenes) {
    if (!selected.has(scene.key)) continue;
    for (const path of Object.values(scene.screenshots)) {
      const name = basename(path);
      if (path === `${run.commit}/${name}`) replaced.add(name.toLowerCase());
    }
  }
  for (const file of await readdir(previous.folder, { withFileTypes: true }))
    if (file.isFile() && !replaced.has(file.name.toLowerCase()))
      await copyFile(join(previous.folder, file.name), join(run.out, file.name));
}

type PartialReason = Extract<keyof typeof en, `prototype.partial${string}`>;

/** Keep full coverage only if the previous run and every retained scene still have proof. */
export async function partialReason(
  old: SnapshotReport | undefined,
  run: Run,
  picked: ReadonlySet<string>,
  all: readonly Scene[],
  report: { dirty: boolean; design: string | undefined; inputsFingerprint: string | undefined },
  inputs: SnapshotInputs | undefined,
): Promise<PartialReason | undefined> {
  if (!old || old.scene !== undefined || !old.problems.length) return 'prototype.partialNoFailure';
  if (old.commit !== run.commit) return 'prototype.partialCommit';
  if (old.dirty !== report.dirty) return 'prototype.partialDirty';
  if (old.design !== report.design) return 'prototype.partialDesign';
  if (!report.inputsFingerprint || old.inputsFingerprint !== report.inputsFingerprint)
    return 'prototype.partialInputs';

  const keys = new Set(all.map((scene) => scene.key));
  const failures = new Set(old.problems.map((problem) => problem.scene));
  const previous = new Map(old.scenes.map((scene) => [scene.key, scene]));
  if (
    previous.size !== old.scenes.length ||
    [...previous.keys()].some((key) => !keys.has(key)) ||
    all.some(({ key }) => !previous.has(key) && !failures.has(key)) ||
    [...failures].some((key) => key === undefined || !picked.has(key))
  )
    return 'prototype.partialCoverage';

  const looks = run.looks.flatMap((theme) =>
    Object.keys(theme.color)
      .filter((mode) => photographed(theme.key, mode, run.product))
      .map((mode) => lookKey(theme.key, mode)),
  );
  if (old.reuseReport !== undefined || old.scenes.some((scene) => scene.reusedFrom)) {
    try {
      if (!run.root) return 'prototype.partialEvidence';
      requireReusedScenes(run.root, old, false);
    } catch {
      return 'prototype.partialEvidence';
    }
  }
  for (const scene of old.scenes) {
    if (picked.has(scene.key)) continue;
    const shots = boundShots(run.commit, scene);
    if (
      !shots ||
      shots.length !== looks.length ||
      scene.apiCalls !== false ||
      !scene.fingerprint ||
      (scene.fingerprint !== inputs?.fingerprints.get(scene.key) &&
        scene.fingerprint !== reuseFingerprint(inputs, scene))
    )
      return 'prototype.partialEvidence';
    const hashes = await hashShots(run.out, run.commit, scene);
    if (
      !hashes ||
      looks.some((look) => hashes[look] !== scene.screenshotHashes?.[look] || !hashes[look])
    )
      return 'prototype.partialEvidence';
  }
}
