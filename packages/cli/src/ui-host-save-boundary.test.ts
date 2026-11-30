import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  authorizeSave,
  contentHash,
  type HostSave,
  type HostSaveAnswer,
  publishSave,
} from './commands/ui/host-save.ts';
import { Runner } from './commands/ui/runner.ts';
import { gitFor } from './commands/ui/save-git.ts';
import { createUiServer } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture, viewer } from './test/host-save-fixture.ts';

afterEach(clearHostSaves);
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

it('validates the host save timeout when the server starts', async () => {
  const save = vi.fn<HostSave>();
  for (const saveTimeoutMs of [0, -1, 30_001, 0.5, Number.NaN])
    await expect(hostSaveFixture(save, { saveTimeoutMs })).rejects.toThrow('timeout');
});

it('requires sign-in before accepting a host save configuration', async () => {
  const f = await hostSaveFixture();
  expect(() =>
    createUiServer({
      product: 'Fixture',
      script: async () => '',
      save: async () => ({ status: 'pending' }),
      runner: new Runner(f.root),
      stack: new Stack(f.root, { app: '', admin: '', api: '' }),
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    }),
  ).toThrow('requires signIn');
});

it('accepts the first save with an empty base in an unborn main checkout', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'first save' }));
  const f = await hostSaveFixture(save);
  git(f.root, 'update-ref', '-d', 'refs/heads/main');
  f.put('plan/brief.md', 'first brief');
  expect((await f.reviewed({ step: 'brief' })).body.ok).toBe(true);
  expect(save.mock.calls[0]?.[0]).toMatchObject({
    base: '',
    files: [{ path: 'plan/brief.md', hash: expect.any(String) }],
  });
  expect(git(f.root, 'show', 'HEAD:plan/brief.md')).toBe('first brief');
});

it('asks for an unborn prepared save even when its bytes are already staged', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'not_saved', code: 'denied' }));
  const f = await hostSaveFixture(save);
  git(f.root, 'update-ref', '-d', 'refs/heads/main');
  const content = f.read('plan/agents.md');
  await expect(
    publishSave(f.root, 'level', 'plan/agents.md', content, {
      hosted: true,
      identity: { viewer },
      save,
    }),
  ).rejects.toThrow('Reason: denied');
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ step: 'level', base: '' }),
  );
  expect(f.read('plan/agents.md')).toBe(content);
});

it('a missing verified viewer fails closed without calling the host', async () => {
  const save = vi.fn<HostSave>();
  const f = await hostSaveFixture(save);
  await expect(
    authorizeSave(
      f.root,
      gitFor(f.root),
      'plan',
      f.head(),
      [],
      { save, hosted: true },
      async () => [],
    ),
  ).rejects.toThrow('invalid');
  expect(save).not.toHaveBeenCalled();
});

it('reports a deletion with a null new-content hash', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'delete' }));
  const f = await hostSaveFixture(save);
  f.put('plan/brief.md', 'old brief');
  commit(f.root);
  const base = f.head();
  git(f.root, 'rm', 'plan/brief.md');
  const result = await f.reviewed({ step: 'plan' });
  expect(result.body.ok).toBe(true);
  expect(save.mock.calls[0]?.[0]).toMatchObject({
    base,
    files: [{ path: 'plan/brief.md', hash: null }],
  });
});

it('gates a submodule update using the hash of its new commit pointer', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'gitlink' }));
  const f = await hostSaveFixture(save);
  const source = await hostSaveFixture();
  const old = source.head();
  git(source.root, 'commit', '--allow-empty', '-qm', 'next pointer');
  const next = source.head();
  git(f.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', source.root, 'vendor');
  git(join(f.root, 'vendor'), 'checkout', old);
  commit(f.root);
  git(join(f.root, 'vendor'), 'checkout', next);
  const base = f.head();
  const preview = await f.call('/api/save', { step: 'prototype', files: ['vendor'] });
  expect(save).not.toHaveBeenCalled();
  expect(
    (
      await f.call('/api/save', {
        step: 'prototype',
        files: ['vendor'],
        fingerprint: preview.body.fingerprint,
      })
    ).body.ok,
  ).toBe(true);
  expect(save.mock.calls[0]?.[0]).toMatchObject({
    base,
    files: [{ path: 'vendor', hash: contentHash(next) }],
  });
  expect(git(f.root, 'ls-tree', 'HEAD', '--', 'vendor')).toBe(`160000 commit ${next}\tvendor`);
});

it('a late saved answer after timeout never publishes or commits the level', async () => {
  const late = Promise.withResolvers<HostSaveAnswer>();
  const save = vi.fn<HostSave>(() => late.promise);
  const f = await hostSaveFixture(save, { saveTimeoutMs: 1 });
  const base = f.head();
  const before = f.read('plan/agents.md');
  const result = await f.call('/api/level', { level: 'guide' });
  expect(result.body.code).toBe('save_authority_timeout');
  late.resolve({ status: 'saved', receipt: 'too late' });
  await late.promise;
  expect(f.read('plan/agents.md')).toBe(before);
  expect(f.head()).toBe(base);
  expect(save).toHaveBeenCalledTimes(1);
});

it('server shutdown cancels a waiting host, refusing without publishing a file', async () => {
  const save = vi.fn<HostSave>(() => {
    f.server.close();
    return new Promise(() => {});
  });
  const f = await hostSaveFixture(save);
  const base = f.head();
  const before = f.read('plan/agents.md');
  const result = await f.call('/api/level', { level: 'guide' });
  expect(result.body.code).toBe('save_authority_error');
  expect(save.mock.calls[0]?.[0].signal.aborted).toBe(true);
  expect(f.read('plan/agents.md')).toBe(before);
  expect(f.head()).toBe(base);
});

it('a moved base cannot use a previous saved answer to make another commit', async () => {
  const save = vi.fn<HostSave>(async () => {
    git(f.root, 'commit', '--allow-empty', '-qm', 'another writer');
    moved = f.head();
    return { status: 'saved', receipt: 'old base' };
  });
  const f = await hostSaveFixture(save);
  let moved = '';
  f.put('plan/brief.md', 'draft');
  expect((await f.reviewed({ step: 'plan' })).body.code).toBe('save_artifact_changed');
  expect(f.head()).toBe(moved);
  expect(f.read('plan/brief.md')).toBe('draft');
});
