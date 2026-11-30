import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { t } from './commands/prototype/messages.ts';
import type { SnapshotReport } from './commands/prototype/report.ts';
import { reviewFingerprint, snapshotContents } from './commands/prototype/review-snapshot.ts';
import { sha256 } from './commands/prototype/snapshot-hashes.ts';
import type { ReportScene } from './commands/prototype/snapshot-shots.ts';
import { UnfinishedSnapshot } from './commands/prototype/snapshot-trust.ts';
import { readVersions, recordVersion } from './commands/prototype/versions.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { prototypeApproval } from './commands/ui/loop-approve.ts';
import { prototypeArtifact } from './commands/ui/prototype-approval-artifact.ts';
import {
  captureReviewProof,
  localSnapshotResult,
  verifyRecordProof,
} from './commands/ui/prototype-review.ts';

const change = 'C-001';
const data = Buffer.from('{"records":[],"relationships":[]}');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVZsAAAAASUVORK5CYII=',
  'base64',
);
const editedPng = Buffer.concat([png, Buffer.from([1])]);

function product() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-reuse-approval-')));
  const git = (...args: string[]) => hostGitSync(root, args).trim();
  const put = (name: string, contents: string | Buffer) => {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  };
  const commit = (name: string) => {
    git('add', '.');
    git('commit', '-qm', name);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'user.name', 'Fixture');
  git('config', 'core.autocrlf', 'false');
  put('.gitignore', 'prototype/snapshots/**/*.png\n');
  put(
    'plan/changes/C-001-reuse.md',
    [
      '---',
      'id: C-001',
      'title: Review',
      'milestone: First',
      'type: feature',
      'touches: {}',
      'doneWhen: [pnpm test]',
      '---',
      'Review the snapshot.',
    ].join('\n'),
  );
  put(
    'prototype/scenes.ts',
    'export default { scenes: [{ key: "copy" }, { key: "fresh" }], flows: [] };',
  );
  return { root, put, commit };
}

function scene(key: string, folder: string, image = png): ReportScene {
  return {
    key,
    title: key,
    surface: 'app',
    frame: 'phone',
    screenshots: { fixture: `${folder}/${key}.fixture.png` },
    screenshotHashes: { fixture: sha256(image) },
    fingerprint: 'a'.repeat(64),
    apiCalls: false,
  };
}

function report(folder: string, day: string, scenes: ReportScene[]): SnapshotReport {
  return {
    commit: folder,
    createdAt: `2026-01-${day}T00:00:00.000Z`,
    dirty: false,
    themes: ['fixture'],
    locales: ['en'],
    scenes,
    problems: [],
  };
}

function mixedSnapshot(fixture: ReturnType<typeof product>, tamper: 'hash' | 'dirty') {
  const { commit, put } = fixture;
  const ancestor = commit('source').slice(0, 8);
  const old = report(ancestor, '01', [scene('copy', ancestor), scene('fresh', ancestor)]);
  old.dirty = tamper === 'dirty';
  put(`prototype/snapshots/${ancestor}/report.json`, JSON.stringify(old));
  const ref = commit('save ancestor report');
  const folder = ref.slice(0, 8);
  const path = `prototype/snapshots/${folder}`;
  const image = tamper === 'hash' ? editedPng : png;
  const mixed = report(folder, '02', [
    { ...scene('copy', folder, image), reusedFrom: ancestor },
    scene('fresh', folder),
  ]);
  mixed.reuseReport = ref;
  const bytes = Buffer.from(JSON.stringify(mixed));
  put(`${path}/report.json`, bytes);
  put(`${path}/data.json`, data);
  put(`${path}/copy.fixture.png`, image);
  put(`${path}/fresh.fixture.png`, png);
  const head = commit('save mixed report');
  return { ref, head, path, fingerprints: snapshotContents(bytes, data).fingerprints };
}

it.each(['hash', 'dirty'] as const)(
  'refuses a mixed snapshot with tampered %s evidence at every approval entry point',
  async (tamper) => {
    const fixture = product();
    const { root, put, commit } = fixture;
    try {
      const { ref, head, path, fingerprints } = mixedSnapshot(fixture, tamper);
      const source = { change, checkout: root, commit: ref, dirty: false };
      const proof = { ...source, fingerprint: reviewFingerprint(fingerprints) };
      await expect
        .soft(recordVersion(root, change, 'Review mixed snapshot', new Date(), false))
        .rejects.toThrow(UnfinishedSnapshot);
      expect.soft(() => captureReviewProof(source, path)).toThrow(UnfinishedSnapshot);
      expect
        .soft(() => verifyRecordProof({ ...source, commit: head }, proof))
        .toThrow(UnfinishedSnapshot);

      // Simulate an already recorded review of the tampered report's exact bytes.
      put(
        `prototype/versions/${change}.json`,
        JSON.stringify({
          change,
          versions: [
            {
              ...fingerprints,
              commit: ref,
              version: 1,
              why: 'Review mixed snapshot',
              at: new Date().toISOString(),
            },
          ],
        }),
      );
      commit('save version record');
      expect.soft(() => prototypeArtifact(root, change, 1, true, true)).toThrow(UnfinishedSnapshot);
      expect
        .soft(await prototypeApproval(root, { change, version: 1 }, 'fixture@example.test'))
        .toMatchObject({ status: 409, body: { error: t('prototype.unfinishedSnapshot') } });
      expect(readVersions(root, change).approved).toBeUndefined();
      expect(readFileSync(join(root, path, 'copy.fixture.png'))).toEqual(
        tamper === 'hash' ? editedPng : png,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  120_000,
);

it('keeps the source commit in the reuse label for a long scene key', () => {
  const root = mkdtempSync(join(tmpdir(), 'ape-reuse-label-'));
  const folder = 'prototype/snapshots/abcdef1';
  const path = join(root, folder);
  try {
    mkdirSync(path, { recursive: true });
    const key = 'scene-name-'.repeat(11);
    writeFileSync(
      join(path, 'report.json'),
      JSON.stringify({
        scenes: [{ key, reusedFrom: 'abcdef2' }],
      }),
    );
    expect(localSnapshotResult(root, folder)).toEqual({
      scenes: 1,
      reused: [{ scene: key.slice(0, 100), commit: 'abcdef2' }],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
