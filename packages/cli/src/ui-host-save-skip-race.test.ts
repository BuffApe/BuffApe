import { execFileSync } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { readVersions } from './commands/prototype/versions.ts';
import { contentHash, type HostSave } from './commands/ui/host-save.ts';
import * as records from './commands/ui/save-record.ts';
import * as saves from './commands/ui/save-route.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import {
  clearHostSaves,
  hostSaveFixture,
  prototypeRecord,
  viewer,
} from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterEach(async () => {
  vi.restoreAllMocks();
  await clearHostSaves();
});

it.each(['draft', 'commit'] as const)(
  'an unchanged level still asks before committing a concurrent %s',
  async (writer) => {
    const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'initial level' }));
    const f = await hostSaveFixture(save);
    expect((await f.call('/api/level', { level: 'guide' })).body.ok).toBe(true);
    save.mockClear();
    const before = f.read('plan/agents.md');
    let expectedHead = f.head();
    let expectedBytes = '';
    const original = saves.studioSave;
    vi.spyOn(saves, 'studioSave').mockImplementation(
      (root, body, person, automatic, options = {}) =>
        original(root, body, person, automatic, {
          ...options,
          prepare: async (git) => {
            const authorized = await options.prepare?.(git);
            expect(authorized).toBeUndefined();
            expect(save).not.toHaveBeenCalled();
            // Another writer outside the studio's doors (they take the save lock) can change the
            // file after the skip decision; the agents door is refused as busy meanwhile.
            expect((await f.call('/api/agents', { role: 'loop', agent: 'codex' })).status).toBe(
              409,
            );
            f.put('plan/agents.md', before.replace('default: claude', 'default: codex'));
            expect(f.read('plan/agents.md')).not.toBe(before);
            if (writer === 'commit') {
              expectedHead = commit(f.root);
              // Reproduce the prepared write landing after the other writer's commit.
              f.put('plan/agents.md', before);
            }
            expectedBytes = f.read('plan/agents.md');
            return authorized;
          },
        }),
    );
    save.mockImplementation(async (input) => {
      expect(input).toMatchObject({
        step: 'level',
        base: expectedHead,
        viewer,
        files: [{ path: 'plan/agents.md', hash: contentHash(expectedBytes) }],
      });
      return { status: 'not_saved', code: 'race_denied' };
    });
    const result = await f.call('/api/level', { level: 'guide' });
    expect(result.body).toMatchObject({ ok: false, status: 'not_saved', code: 'race_denied' });
    expect(save).toHaveBeenCalledTimes(1);
    expect(f.head()).toBe(expectedHead);
    if (writer === 'commit') expect(git(f.root, 'show', 'HEAD:plan/agents.md')).toContain('codex');
  },
);

it('asks about the bytes Git commits when core.autocrlf normalizes a concurrent draft', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'level' }));
  const f = await hostSaveFixture(save);
  expect((await f.call('/api/level', { level: 'guide' })).body.ok).toBe(true);
  git(f.root, 'config', 'core.autocrlf', 'true');
  save.mockClear();
  const draft = '---\r\ndefault: codex\r\nwork: {}\r\nlevel: guide\r\n---\r\n';
  const original = saves.studioSave;
  vi.spyOn(saves, 'studioSave').mockImplementation((root, body, person, automatic, options = {}) =>
    original(root, body, person, automatic, {
      ...options,
      prepare: async (git) => {
        const authorized = await options.prepare?.(git);
        expect(authorized).toBeUndefined();
        f.put('plan/agents.md', draft);
        return authorized;
      },
    }),
  );
  const result = await f.call('/api/level', { level: 'guide' });
  expect(result.body.ok).toBe(true);
  const committed = execFileSync('git', ['cat-file', 'blob', 'HEAD:plan/agents.md'], {
    cwd: f.root,
  });
  expect(committed.toString()).toBe(draft.replaceAll('\r\n', '\n'));
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      step: 'level',
      files: [{ path: 'plan/agents.md', hash: contentHash(committed) }],
    }),
  );
});

it('a saved level answer cannot commit bytes written after the host was asked', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'level' }));
  const f = await hostSaveFixture(save);
  const head = f.head();
  const original = saves.studioSave;
  vi.spyOn(saves, 'studioSave').mockImplementation((root, body, person, automatic, options = {}) =>
    original(root, body, person, automatic, {
      ...options,
      prepare: async (git) => {
        const authorized = await options.prepare?.(git);
        expect(authorized).toBeDefined();
        f.put('plan/agents.md', '---\ndefault: codex\nwork: {}\nlevel: lead\n---\n');
        return authorized;
      },
    }),
  );
  const result = await f.call('/api/level', { level: 'lead' });
  expect(result.body).toMatchObject({ ok: false, code: 'save_artifact_changed' });
  expect(save).toHaveBeenCalledTimes(1);
  expect(f.head()).toBe(head);
});

it('an unchanged approval still asks before committing a concurrent record draft', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'not_saved', code: 'record_denied' }));
  const f = await hostSaveFixture(save);
  await prototypeRecord(f.root);
  const head = commit(f.root);
  const file = 'prototype/versions/C-001.json';
  const original = records.prepareRecord;
  let expectedBytes = '';
  vi.spyOn(records, 'prepareRecord').mockImplementation(async (...args) => {
    const prepared = await original(...args);
    expect(prepared.authorized).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
    // Record publishes outside the approval's save lock; use a valid new version record.
    const current = readVersions(f.root, 'C-001');
    const first = current.versions[0];
    if (!first) throw new Error('Missing fixture version');
    current.versions.push({ ...first, version: 2, why: 'Concurrent Record' });
    expectedBytes = `${JSON.stringify(current, null, 2)}\n`;
    f.put(file, expectedBytes);
    return prepared;
  });
  await expect(
    saves.savePrototypeApproval(
      f.root,
      'C-001',
      () => readVersions(f.root, 'C-001'),
      viewer.email ?? viewer.name,
      undefined,
      { save, hosted: true, identity: { viewer } },
    ),
  ).rejects.toThrow('record_denied');
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      step: 'prototype-approval',
      base: head,
      viewer,
      files: [{ path: file, hash: contentHash(expectedBytes) }],
    }),
  );
  expect(f.head()).toBe(head);
});

it('a concurrent record commit remains protected by the approval base check', async () => {
  const save = vi.fn<HostSave>();
  const f = await hostSaveFixture(save);
  await prototypeRecord(f.root);
  commit(f.root);
  const file = 'prototype/versions/C-001.json';
  let otherHead = '';
  const original = records.prepareRecord;
  vi.spyOn(records, 'prepareRecord').mockImplementation(async (...args) => {
    const prepared = await original(...args);
    const current = readVersions(f.root, 'C-001');
    const first = current.versions[0];
    if (!first) throw new Error('Missing fixture version');
    first.why = 'Another writer';
    f.put(file, `${JSON.stringify(current, null, 2)}\n`);
    otherHead = commit(f.root);
    return prepared;
  });
  await expect(
    saves.savePrototypeApproval(
      f.root,
      'C-001',
      () => readVersions(f.root, 'C-001'),
      viewer.email ?? viewer.name,
      undefined,
      { save, hosted: true, identity: { viewer } },
    ),
  ).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  expect(f.head()).toBe(otherHead);
  expect(git(f.root, 'show', `HEAD:${file}`)).toContain('Another writer');
});
