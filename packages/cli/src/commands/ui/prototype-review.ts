import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { reusedSnapshotSceneSchema } from '@buffcore/contracts/workbench';
import { requireSavedSnapshot } from '../prototype/record-look.ts';
import { type GitRead, snapshotsDir } from '../prototype/report.ts';
import {
  checkReviewProof,
  type ReviewProof,
  reviewFingerprint,
  snapshotContents,
  snapshotSource,
} from '../prototype/review-snapshot.ts';
import { findAncestor } from '../prototype/snapshot-ancestor.ts';
import { requireReusedScenes } from '../prototype/snapshot-reuse.ts';
import { recoverSnapshots } from '../prototype/snapshot-storage.ts';
import { parseReport, requireFinishedReport } from '../prototype/snapshot-trust.ts';
import { readVersions, versionSnapshot } from '../prototype/versions.ts';
import { authorityGitBytes } from './authority-git.ts';
import { commandT } from './commands.ts';
import { linkedCheckout, type PrototypeSource, snapshotCheckout } from './prototype-checkout.ts';
import { t as saveT } from './save-messages.ts';

export { linkedCheckout, type PrototypeSource } from './prototype-checkout.ts';

export function linkedRefusal(root: string, change: string): string | undefined {
  try {
    const place = linkedCheckout(root, change);
    return place && `${saveT('ui.save.linked')} ${linkedSteps(place, change)}`;
  } catch {
    return undefined;
  }
}

/** A change kept in its own checkout: no studio saves or records it (`linkedSteps` says why). */
export class LinkedCheckout extends Error {}

/** The studio saves only on main: why a change in its own checkout is not saved or recorded here. */
export const linkedSteps = (
  place: { path: string; here: boolean; coding: boolean },
  change: string,
) =>
  commandT('ui.snapshot.linked', {
    path: place.path,
    here: place.here ? 'yes' : 'no',
    coding: place.coding ? 'yes' : 'no',
    change,
  });

/** Resolve the selected change through Git, never through a caller-supplied path. */
export function prototypeSource(root: string, change: string): PrototypeSource {
  return snapshotCheckout(root, change).source;
}

function snapshotResult(report: { scenes: unknown[]; api?: unknown }) {
  const { scenes } = report;
  const reused = scenes.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const scene = entry as Record<string, unknown>;
    const label = reusedSnapshotSceneSchema.safeParse({
      scene: typeof scene.key === 'string' ? scene.key.slice(0, 100) : scene.key,
      commit: scene.reusedFrom,
    });
    return label.success ? [label.data] : [];
  });
  // A run on a stand-in API drew a scene that calls it without an answer: say which ones.
  const withoutApi =
    report.api === 'stand-in'
      ? scenes.flatMap((entry) => {
          const scene = entry as Record<string, unknown> | null;
          return scene?.apiCalls === true && typeof scene.key === 'string'
            ? [scene.key.slice(0, 100)]
            : [];
        })
      : [];
  return {
    scenes: scenes.length,
    ...(reused.length ? { reused } : {}),
    ...(withoutApi.length ? { withoutApi } : {}),
  };
}

export function localSnapshotResult(root: string, folder: string | undefined) {
  if (!folder || !/^prototype\/snapshots\/[a-f0-9]{7,64}$/.test(folder))
    throw new Error('Missing review artifacts');
  const report = parseReport(readFileSync(join(root, folder, 'report.json')));
  if (!Array.isArray(report.scenes)) throw new Error('Missing review scenes');
  return snapshotResult(report);
}

/** Recover the approval labels from the current saved report after a studio restart. */
export function savedSnapshotResult(root: string, commit: string, change: string, read?: GitRead) {
  const found = findAncestor(root, commit, read);
  if (!found || (!found.report.reuseReport && found.report.api !== 'stand-in')) return;
  try {
    // Once the version record is saved, its report hash identifies what approval will show.
    const version = readVersions(root, change).versions.at(-1);
    if (version?.report !== found.hash || version.commit !== found.source)
      snapshotSource(root, found.report, read ?? authorityGitBytes);
    return snapshotResult(found.report);
  } catch {
    return;
  }
}

/** Only ordinary, regular review files beneath this exact checkout can issue proof. */
export function captureReviewProof(
  source: PrototypeSource,
  folder: string | undefined,
): ReviewProof {
  recoverSnapshots(snapshotsDir(source.checkout));
  if (!folder || !/^prototype\/snapshots\/[a-f0-9]{7,64}$/.test(folder))
    throw new Error('Missing review artifacts');
  const directory = resolve(source.checkout, folder);
  if (realpathSync.native(directory) !== directory) throw new Error('Linked review artifacts');
  const read = (name: string) => {
    const file = join(directory, name);
    if (!lstatSync(file).isFile()) throw new Error('Not a review file');
    return readFileSync(file);
  };
  const saved = snapshotContents(read('report.json'), read('data.json'));
  requireReusedScenes(source.checkout, saved.report, true);
  const proof = {
    change: source.change,
    checkout: source.checkout,
    commit: source.commit,
    fingerprint: reviewFingerprint(saved.fingerprints),
  };
  checkReviewProof(
    source.checkout,
    source.change,
    snapshotSource(source.checkout, saved.report, authorityGitBytes),
    saved.fingerprints,
    proof,
  );
  return proof;
}

/** Reuse the review reader and source gate after the person saves the snapshot artifacts. */
export function verifyRecordProof(
  source: PrototypeSource,
  proof: ReviewProof,
  read: GitRead = authorityGitBytes,
): ReviewProof {
  if (
    source.dirty ||
    read(source.checkout, ['status', '--porcelain', '--', 'prototype/snapshots/'])
      .toString('utf8')
      .trim()
  )
    throw new Error('Unsaved review');
  const saved = versionSnapshot(source.checkout, source.commit, undefined, read);
  requireSavedSnapshot(saved.report);
  requireFinishedReport(saved.report, saved.snapshot);
  requireReusedScenes(source.checkout, saved.report, false, read);
  checkReviewProof(
    source.checkout,
    source.change,
    snapshotSource(source.checkout, saved.report, read),
    saved.fingerprints,
    proof,
  );
  return proof;
}
