import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { checkPlaces, placesProblems } from './commands/check-places.ts';
import { readPlaces } from './commands/extension/places-approval.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { contentHash, type HostSave } from './commands/ui/host-save.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture, viewer } from './test/host-save-fixture.ts';
import { config, grant } from './test/places-fixture.ts';

const pair = { kind: 'places', extension: 'a', host: 'x.example' };
const file = 'plan/places.json';
const previousExit = process.exitCode;
afterEach(async () => {
  await clearHostSaves();
  vi.restoreAllMocks();
  process.exitCode = previousExit;
});
const projection: HostApproval = async ({ artifact, viewer }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
    signatures: [
      {
        by: viewer.email ?? viewer.name,
        at: new Date().toISOString(),
        commit: artifact.commit,
        fingerprint: artifact.fingerprint,
      },
    ],
  },
});
async function fixture(save?: HostSave, approval?: HostApproval) {
  const f = await hostSaveFixture(save, { approval });
  config(f.root, { a: grant('x.example'), b: grant('y.example') });
  commit(f.root);
  return f;
}

it.each([false, true])(
  'a save refusal leaves no record or commit (host approval: %s)',
  async (hosted) => {
    const save = vi.fn<HostSave>(async () => ({ status: 'not_saved', code: 'places_denied' }));
    const f = await fixture(save, hosted ? projection : undefined);
    const head = f.head();
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({ status: 'not_saved', code: 'places_denied' });
    expect(save).toHaveBeenCalledTimes(1);
    expect(existsSync(join(f.root, file))).toBe(false);
    expect(f.head()).toBe(head);
  },
);

it.each([false, true])(
  'authorizes the exact prepared bytes and verified viewer before writing (host approval: %s)',
  async (hosted) => {
    const save = vi.fn<HostSave>(async (input) => {
      expect(existsSync(join(f.root, file))).toBe(false);
      expect(input.viewer).toEqual(viewer);
      expect(Object.isFrozen(input.viewer)).toBe(true);
      return { status: 'saved', receipt: 'places accepted' };
    });
    const f = await fixture(save, hosted ? projection : undefined);
    const head = f.head();
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(hosted ? 201 : 200);
    const text = readFileSync(join(f.root, file), 'utf8');
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      step: 'places-approval',
      base: head,
      viewer,
      files: [{ path: file, hash: contentHash(text) }],
    });
    expect(readPlaces(f.root).approvals[0]?.signatures[0]?.by).toBe(viewer.email);
    expect(f.head()).not.toBe(head);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(text.trim());
  },
);

it('without save, local approval keeps its existing write and idempotency behaviour', async () => {
  const f = await fixture();
  expect((await f.call('/api/approve', pair)).status).toBe(200);
  const before = f.read(file);
  const committed = f.head();
  expect((await f.call('/api/approve', pair)).status).toBe(200);
  expect(f.read(file)).toBe(before);
  expect(f.head()).toBe(committed);
});

it('refuses a grant changed while the save authority is deciding without publishing bytes', async () => {
  const save = vi.fn<HostSave>(async () => {
    config(f.root, {});
    return { status: 'saved', receipt: 'too late' };
  });
  const f = await fixture(save);
  const result = await f.call('/api/approve', pair);
  expect(result.status).toBe(409);
  expect(result.body).toMatchObject({ code: 'save_artifact_changed' });
  expect(existsSync(join(f.root, file))).toBe(false);
});

it('keeps an existing record byte-for-byte when saving another place is refused', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'first' }));
  const f = await fixture(save);
  expect((await f.call('/api/approve', pair)).status).toBe(200);
  const before = f.read(file);
  save.mockResolvedValue({ status: 'not_saved', code: 'second_denied' });
  expect(
    (await f.call('/api/approve', { kind: 'places', extension: 'b', host: 'y.example' })).status,
  ).toBe(409);
  expect(f.read(file)).toBe(before);
});

it('publishes and commits a host approval to the same record a clean build checks', async () => {
  const authority = vi.fn(projection);
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'approved bytes' }));
  const f = await fixture(save, authority);
  // This build checkout sees committed files, like CI; a host verdict alone cannot enter it.
  const build = join(f.root, '.ape/build');
  git(f.root, 'worktree', 'add', '--detach', build, 'HEAD');
  const output = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = 0;
  expect((await f.call('/api/approve', pair)).status).toBe(201);
  expect(authority).toHaveBeenCalledTimes(1);
  expect(readPlaces(f.root).approvals).toHaveLength(1);
  await checkPlaces(build);
  expect(process.exitCode).toBe(1);
  expect(output.mock.calls.flat().join('\n')).toMatch(
    /a sends.*x.example.*ape extension approve-places/,
  );
  expect(output.mock.calls.flat().join('\n')).toContain('commit plan/places.json');
  // Keep the second declared pair approved too, so the passing check covers the whole grant.
  expect(
    (await f.call('/api/approve', { kind: 'places', extension: 'b', host: 'y.example' })).status,
  ).toBe(201);
  const approved = f.head();
  expect(git(f.root, 'show', `HEAD:${file}`)).toBe(f.read(file).trim());
  expect(save.mock.calls.at(-1)?.[0]).toMatchObject({
    step: 'places-approval',
    viewer,
    files: [{ path: file, hash: contentHash(f.read(file)) }],
  });
  git(build, 'reset', '--hard', approved);
  process.exitCode = 0;
  output.mockClear();
  await checkPlaces(build);
  expect(process.exitCode).toBe(0);
  expect(await placesProblems(build)).toEqual([]);
  expect(output).not.toHaveBeenCalled();
  const before = f.read(file);
  expect((await f.call('/api/approve', pair)).status).toBe(201);
  expect(f.read(file)).toBe(before);
  git(f.root, 'worktree', 'remove', '--force', build);
});

it.each(['plan/places.json', 'plan/Places.json'])(
  'a plan save leaves chat-written %s uncommitted in other',
  async (recordPath) => {
    const f = await fixture();
    f.put('plan/brief.md', '# A plan\n');
    f.put(
      recordPath,
      JSON.stringify({
        approvals: [
          {
            kind: 'places',
            signatures: [
              {
                by: 'invented@example.test',
                at: new Date().toISOString(),
                commit: 'a'.repeat(40),
                fingerprint: 'a@x.example',
              },
            ],
          },
        ],
      }),
    );
    const result = await f.reviewed({ step: 'plan' });
    expect(result.body).toMatchObject({ ok: true, files: ['plan/brief.md'], other: [recordPath] });
    expect(() => git(f.root, 'show', `HEAD:${recordPath}`)).toThrow();
    expect(existsSync(join(f.root, recordPath))).toBe(true);
  },
);

it.each(['brand', 'prototype'])(
  'a generic %s save cannot select the places record explicitly',
  async (step) => {
    const f = await fixture();
    const head = f.head();
    f.put(file, '{"approvals":[]}');
    const body = { step, files: [file] };
    let result = await f.call('/api/save', body);
    if (result.body.fingerprint)
      result = await f.call('/api/save', { ...body, fingerprint: result.body.fingerprint });
    expect(result.body.other).toContain(file);
    expect(result.body.files ?? result.body.preview).toEqual([]);
    expect(f.head()).toBe(head);
    expect(() => git(f.root, 'show', `HEAD:${file}`)).toThrow();
  },
);
