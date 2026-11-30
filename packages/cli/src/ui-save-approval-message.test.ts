import { afterEach, expect, it, vi } from 'vitest';
import { onFactsChanged } from './commands/ui/merge-events.ts';
import { stepMessage } from './commands/ui/save-publish.ts';
import { saveApprovalRecord } from './commands/ui/save-route.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture, prototypeRecord } from './test/host-save-fixture.ts';
import { config, grant } from './test/places-fixture.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterEach(clearHostSaves);

it.each([false, true])(
  'names the approved change and version through the save path (host: %s)',
  async (hosted) => {
    const f = await hostSaveFixture(
      hosted ? async () => ({ status: 'saved', receipt: 'accepted' }) : undefined,
    );
    await prototypeRecord(f.root);
    const record = JSON.parse(f.read('prototype/versions/C-001.json'));
    const version = record.versions[0];
    f.put(
      'prototype/versions/C-006.json',
      JSON.stringify({
        change: 'C-006',
        versions: [1, 2, 3].map((number) => ({ ...version, version: number })),
      }),
    );
    commit(f.root);
    const result = await f.call('/api/approve', { kind: 'prototype', change: 'C-006', version: 2 });
    expect(result.status).toBe(201);
    expect(
      JSON.parse(git(f.root, 'show', 'HEAD:prototype/versions/C-006.json')).approved.version,
    ).toBe(2);
    expect(git(f.root, 'log', '-1', '--format=%s')).toBe('prototype: approve C-006 v2');
  },
);

it('names the newer version a partial signature is for, beside the approval in force', () => {
  const file = 'prototype/versions/C-006.json';
  const record = (pending?: number) =>
    JSON.stringify({
      approved: { version: 2 },
      ...(pending ? { pending: { version: pending } } : {}),
    });
  expect(stepMessage('prototype-approval', 1, { file, record: record(4) })).toBe(
    'prototype: approve C-006 v4 (partial)',
  );
  expect(stepMessage('prototype-approval', 1, { file, record: record() })).toBe(
    'prototype: approve C-006 v2',
  );
});

it('names a places approval through the save path', async () => {
  const f = await hostSaveFixture();
  config(f.root, { a: grant('x.example') });
  commit(f.root);
  expect(
    (await f.call('/api/approve', { kind: 'places', extension: 'a', host: 'x.example' })).status,
  ).toBe(200);
  expect(git(f.root, 'log', '-1', '--format=%s')).toBe('plan: approve the places');
});

it.each([
  ['C-006', '{"approved":{}}'],
  ['unknown', '{"approved":{"version":2}}'],
  ['C-006', '{invalid'],
  ['C-006', '{"approved":{"version":"2"}}'],
  ['C-006', '{"approved":{"version":0}}'],
])(
  'keeps the old approval message when metadata cannot be read (%s, %s)',
  async (change, bytes) => {
    const f = await hostSaveFixture();
    const file = `prototype/versions/${change}.json` as const;
    await saveApprovalRecord(
      f.root,
      file,
      () => {
        f.put(file, bytes);
        return bytes;
      },
      'person@example.test',
    );
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(bytes);
    expect(git(f.root, 'log', '-1', '--format=%s')).toBe(
      'prototype-approval: saved from the studio',
    );
  },
);

it("tells the studio's cache the unsaved files changed once an approval is saved", async () => {
  const seen: string[] = [];
  const off = onFactsChanged((facts) => seen.push(facts.join('+')));
  try {
    const f = await hostSaveFixture();
    config(f.root, { a: grant('x.example') });
    commit(f.root);
    expect(
      (await f.call('/api/approve', { kind: 'places', extension: 'a', host: 'x.example' })).status,
    ).toBe(200);
    expect(seen).toEqual(['unsaved']);
  } finally {
    off();
  }
});
