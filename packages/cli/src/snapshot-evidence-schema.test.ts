import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { postMergeRun } from './commands/ui/post-merge.ts';
import { releaseApproval } from './commands/ui/release-approval.ts';
import {
  readSnapshotEvidence,
  snapshotFiles,
  writeSnapshotEvidence,
} from './commands/ui/snapshot-evidence.ts';
import { child, clearProducts, product } from './test/change-environment-fixture.ts';
import { deploy, evidence, prove, studio } from './test/snapshot-evidence-fixture.ts';

afterEach(clearProducts);

it.each([
  ['missing version', { version: undefined }],
  ['version zero', { version: 0 }],
  ['future version', { version: 2 }],
  ['string version', { version: '1' }],
  ['extra key', { future: true }],
  ['failed result', { result: 'failed' }],
  ['unknown result', { result: 'healthy' }],
  ['wrong commit', { commit: '0'.repeat(40) }],
  ['missing date', { at: undefined }],
  ['numeric date', { at: 1 }],
  ['invalid date', { at: 'not a date' }],
  ['date without time', { at: '2026-11-11' }],
  ['invalid calendar date', { at: '2026-02-30T00:00:00.000Z' }],
  ['invalid detail', { detail: 1 }],
] as const)(
  'both release doors and cached status refuse %s',
  async (_name, changes) => {
    const { root } = product(true);
    await prove(root);
    expect(releaseApproval(root).status).toBe(201);
    const valid = evidence(root);
    writeFileSync(snapshotFiles(root).evidence, `${JSON.stringify({ ...valid, ...changes })}\n`);
    const start = vi.fn(() => child());
    const ui = await studio(root, start);
    try {
      for (const [path, body] of [
        ['/api/approve', { kind: 'release' }],
        ['/api/run', deploy],
      ] as const) {
        const response = await ui.post(path, body);
        expect(response.status).toBe(409);
        expect(await response.text()).toContain(valid.commit);
      }
      expect(start).not.toHaveBeenCalled();
      expect(
        await postMergeRun(root, { [`post-merge:${valid.commit}`]: { state: 'passed' } }),
      ).toMatchObject({ state: 'failed' });
    } finally {
      await ui.close();
    }
  },
  20_000,
);

it.each(['duplicate result', 'pretty printed', 'reordered', 'missing newline'])(
  'both signed release doors refuse %s evidence text',
  async (kind) => {
    const { root } = product(true);
    await prove(root);
    expect(releaseApproval(root).status).toBe(201);
    const record = evidence(root);
    let text = `${JSON.stringify(record)}\n`;
    if (kind === 'duplicate result')
      text = text.replace('"result":"passed"', '"result":"failed","result":"passed"');
    if (kind === 'pretty printed') text = `${JSON.stringify(record, null, 2)}\n`;
    if (kind === 'reordered')
      text = `${JSON.stringify({ commit: record.commit, result: record.result, at: record.at, version: 1 })}\n`;
    if (kind === 'missing newline') text = text.trimEnd();
    writeFileSync(snapshotFiles(root).evidence, text);
    const start = vi.fn(() => child());
    const ui = await studio(root, start);
    try {
      for (const [path, body] of [
        ['/api/approve', { kind: 'release' }],
        ['/api/run', deploy],
      ] as const)
        expect((await ui.post(path, body)).status).toBe(409);
      expect(readSnapshotEvidence(root).state).toBe('corrupt');
      expect(start).not.toHaveBeenCalled();
    } finally {
      await ui.close();
    }
  },
  20_000,
);

it.each(['passed', 'failed'] as const)(
  'the writer emits only version 1 known keys and round-trips %s',
  async (result) => {
    const { root } = product(true);
    const record = evidence(root, result);
    const supplied = {
      ...record,
      version: 2,
      future: true,
      ...(result === 'failed' ? { detail: 'home: clipped' } : {}),
    };
    await writeSnapshotEvidence(root, supplied);
    const expected = record;
    expect(JSON.parse(readFileSync(snapshotFiles(root).evidence, 'utf8'))).toEqual(expected);
    expect(readSnapshotEvidence(root)).toEqual({ state: 'record', evidence: expected });
  },
);
