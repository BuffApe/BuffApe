import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { t } from './commands/prototype/messages.ts';
import * as versions from './commands/prototype/versions.ts';
import { commandT } from './commands/ui/commands.ts';
import { contentHash, type HostSave, type HostSaveAnswer } from './commands/ui/host-save.ts';
import { viewer } from './test/host-save-fixture.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterEach(clearManualSnapshots);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it.each(['saved', 'not_saved', 'pending', 'throw', 'timeout', 'malformed'])(
  'Record asks before publishing the version (%s), never spawning an ungated child',
  async (status) => {
    const file = 'prototype/versions/C-001.json';
    const save = vi.fn<HostSave>(async () => {
      expect(existsSync(join(f.root, file))).toBe(false);
      expect(f.git('rev-parse', 'HEAD')).toBe(base);
      if (status === 'throw') throw new Error('host error');
      if (status === 'timeout') return new Promise(() => {});
      if (status === 'malformed') return { status: 'saved', receipt: '' };
      return (
        status === 'saved'
          ? { status, receipt: 'version' }
          : status === 'pending'
            ? { status }
            : { status, code: 'denied' }
      ) as HostSaveAnswer;
    });
    const f = await manualSnapshotFixture(undefined, undefined, undefined, {
      signIn: async () => ({ viewer }),
      save,
      saveTimeoutMs: 10,
    });
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    const base = f.commit();
    const result = await f.call('/api/run', { id: 'version:C-001', viewer: { name: 'Forged' } });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      step: 'prototype-version',
      base,
      viewer,
      files: [{ path: file, hash: expect.stringMatching(/^[a-f0-9]{64}$/) }],
    });
    expect(f.started.filter(({ spec }) => spec.args.includes('version'))).toHaveLength(0);
    expect(existsSync(join(f.root, file))).toBe(status === 'saved');
    expect(result.status).toBe(status === 'saved' ? 202 : 409);
    expect(f.git('rev-parse', 'HEAD')).toBe(base);
    if (status === 'saved') {
      expect(save.mock.calls[0]?.[0].files[0]?.hash).toBe(
        contentHash(readFileSync(join(f.root, file))),
      );
      expect(f.runner.all()['version:C-001']?.state).toBe('passed');
    } else expect(f.runner.all()['version:C-001']?.state).toBe('failed');
  },
);

it('rejects a Record without this server’s current passing proof before asking the host', async () => {
  const save = vi.fn<HostSave>();
  const f = await manualSnapshotFixture(undefined, undefined, undefined, {
    signIn: async () => ({ viewer }),
    save,
  });
  expect((await f.call('/api/run', { id: 'version:C-001' })).status).toBe(409);
  expect(save).not.toHaveBeenCalled();
});

it('shows a translated proof sentence instead of a raw Record error', async () => {
  const save = vi.fn<HostSave>();
  const f = await manualSnapshotFixture(undefined, undefined, undefined, {
    signIn: async () => ({ viewer }),
    save,
  });
  await f.start();
  await f.finish();
  f.commit();
  vi.spyOn(versions, 'recordVersion').mockRejectedValue(new Error('private git stderr'));
  const result = await f.call('/api/run', { id: 'version:C-001' });
  expect(result.status).toBe(409);
  expect(result.body.error).toBe(commandT('ui.snapshot.proof'));
  expect(f.runner.all()['version:C-001']?.output).toBe(commandT('ui.snapshot.proof'));
  expect(save).not.toHaveBeenCalled();
});

it.each(['en', 'es'])('keeps a translated Record refusal (%s)', async (language) => {
  vi.stubEnv('LC_ALL', language);
  const save = vi.fn<HostSave>();
  const f = await manualSnapshotFixture(undefined, undefined, undefined, {
    signIn: async () => ({ viewer }),
    save,
  });
  await f.start();
  await f.finish();
  f.commit();
  const original = versions.recordVersion;
  vi.spyOn(versions, 'recordVersion').mockImplementation(async (...args) => {
    f.put('source.ts', 'concurrent dirty checkout');
    return original(...args);
  });
  const result = await f.call('/api/run', { id: 'version:C-001' });
  expect(result.status).toBe(409);
  // The refusal names the file the person saves or sets aside.
  const refusal = t('prototype.dirty', { files: 'source.ts' });
  expect(refusal).toContain('source.ts');
  expect(result.body.error).toBe(refusal);
  expect(f.runner.all()['version:C-001']?.output).toBe(refusal);
  expect(save).not.toHaveBeenCalled();
});
