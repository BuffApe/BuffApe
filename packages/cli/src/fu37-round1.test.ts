import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordVersion } from './commands/prototype/versions.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';

afterEach(async () => {
  vi.unstubAllEnvs();
  await clearManualSnapshots();
});
// Real Git worktrees and HTTP requests are slower under Windows coverage instrumentation.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });
describe('FU37 review proof at real studio routes', () => {
  it('refuses a direct recording request without snapshot proof', async () => {
    const f = await manualSnapshotFixture();
    expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(409);
    expect(f.started).toHaveLength(0);
  });
  it.each(['change', 'fingerprint', 'source'])(
    'refuses foreign or stale %s proof at recording',
    async (mutation) => {
      const f = await manualSnapshotFixture();
      await f.evidence();
      await f.start();
      expect((await f.finish()).status).toBe('passed');
      f.commit();
      if (mutation === 'fingerprint') {
        f.changeReport();
        f.commit();
      }
      if (mutation === 'source') {
        f.put('source.ts', 'export const value = 2;');
        f.commit();
      }
      expect(
        (await f.call('/api/run', { id: `version:${mutation === 'change' ? 'C-002' : 'C-001'}` }))
          .status,
      ).toBe(409);
      expect(f.started).toHaveLength(1);
    },
  );
  it('does not issue proof for a failed report even when stdout claims success', async () => {
    const f = await manualSnapshotFixture();
    await f.evidence();
    f.reportFailed();
    await f.start();
    expect((await f.finish()).status).toBe('failed');
    f.commit();
    await expect(recordVersion(f.root, 'C-001', 'Failed report')).rejects.toThrow();
    expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(409);
  });
  it('writes ordinary review artifacts without prior FU28 evidence and records them', async () => {
    const f = await manualSnapshotFixture();
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    f.commit();
    expect((await f.read()).status).toBe('passed');
    expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(202);
    const record = await recordVersion(f.root, 'C-001', 'Review');
    expect(record.versions).toHaveLength(1);
  });
  it('snapshots the selected linked checkout rather than main', async () => {
    const f = await manualSnapshotFixture();
    const tree = f.linked();
    expect((await f.read()).source.checkout).toBe(tree);
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    expect(f.started[0]?.cwd).toBe(tree);
    expect(f.started[0]?.spec.validationCommit).toBeUndefined();
  });
  it('takes a new snapshot of HEAD after the prior review artifacts were saved', async () => {
    const f = await manualSnapshotFixture();
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    const head = f.commit();
    expect((await f.read()).status).toBe('passed');
    await f.start();
    const next = await f.finish();
    expect(next.status).toBe('passed');
    expect(next.proof.commit).toBe(head);
    expect(f.started).toHaveLength(2);
  });
  it('refuses proof from a checkout that moved after the snapshot', async () => {
    const f = await manualSnapshotFixture();
    const tree = f.linked();
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    f.git('-C', tree, 'add', '.');
    f.git('-C', tree, 'commit', '-qm', 'review files');
    f.git('worktree', 'move', tree, join(f.root, '.trees/moved'));
    expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(409);
    expect(f.started).toHaveLength(1);
  });
  it('rechecks the exact server-issued fingerprint at the actual version write', async () => {
    const f = await manualSnapshotFixture();
    await f.start();
    await f.finish();
    f.commit();
    expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(202);
    const proof = f.started.at(-1)?.spec.reviewProof;
    expect(proof?.change).toBe('C-001');
    f.changeReport();
    f.commit();
    vi.stubEnv('APE_PROTOTYPE_REVIEW_PROOF', JSON.stringify(proof));
    await expect(recordVersion(f.root, 'C-001', 'Changed after dispatch')).rejects.toThrow();
  });
  it('regenerates failed ordinary outputs on Retry while unsaved source stays blocked', async () => {
    const f = await manualSnapshotFixture();
    await f.evidence();
    f.failed(true);
    await f.start();
    expect((await f.finish()).status).toBe('failed');
    f.failed(false);
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    expect(f.started).toHaveLength(2);
    f.put('source.ts', 'unsaved');
    await f.start();
    expect(f.started).toHaveLength(2);
  });
  it.each(['timeout', 'output'])(
    'kills a %s-limited child and never accepts its passing JSON',
    async (limit) => {
      const f = await manualSnapshotFixture({
        timeoutMs: 40,
        maxOutputBytes: limit === 'output' ? 1024 : 8192,
      });
      await f.evidence();
      f.hang(limit === 'output');
      await f.start();
      expect((await f.finish()).status).toBe('failed');
      expect(f.killed).toHaveLength(1);
      expect((await f.read()).proof).toBeUndefined();
    },
  );
});
