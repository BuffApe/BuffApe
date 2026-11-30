import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { brandPreview } from './commands/ui/brand-approval.ts';
import {
  contentHash,
  type HostSave,
  type HostSaveAnswer,
  saveMessage,
} from './commands/ui/host-save.ts';
import { git } from './test/autopilot-fixture.ts';
import {
  clearHostSaves,
  hostSaveFixture,
  prototypeRecord,
  viewer,
} from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
afterEach(async () => {
  await clearHostSaves();
  vi.unstubAllEnvs();
});

it.each(['brief', 'plan', 'journeys'] as const)(
  'gates the %s save once with exact bytes, base and verified viewer',
  async (step) => {
    const save = vi.fn<HostSave>(async (input) => {
      expect(f.head()).toBe(head);
      expect(input).toMatchObject({
        step,
        base: head,
        viewer,
        files: [{ path: 'plan/brief.md', hash: contentHash('new plan\n') }],
      });
      expect(Object.isFrozen(input)).toBe(true);
      expect(Object.isFrozen(input.files[0])).toBe(true);
      expect(Object.isFrozen(input.viewer)).toBe(true);
      return { status: 'saved', receipt: 'host:1' };
    });
    const f = await hostSaveFixture(save);
    const head = f.head();
    f.put('plan/brief.md', 'new plan\n');
    const result = await f.reviewed({ step });
    expect(result.body).toMatchObject({ ok: true, files: ['plan/brief.md'] });
    expect(save).toHaveBeenCalledTimes(1);
    expect(f.head()).not.toBe(head);
    expect(git(f.root, 'log', '-1', '--format=%an <%ae>')).toBe(
      'Verified Person <verified@example.test>',
    );
  },
);

it.each(['brand', 'prototype'] as const)(
  'only asks for the reviewed %s save, then commits it',
  async (step) => {
    const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'accepted' }));
    const f = await hostSaveFixture(save);
    const file = step === 'brand' ? 'design/new.md' : 'prototype/home.tsx';
    f.put(file, 'reviewed bytes');
    const preview = await f.call('/api/save', { step, files: [file] });
    expect(save).not.toHaveBeenCalled();
    expect(preview.body).toMatchObject({ ok: false, preview: [file] });
    const base = f.head();
    const result = await f.call('/api/save', {
      step,
      files: [file],
      fingerprint: preview.body.fingerprint,
    });
    expect(result.body.ok).toBe(true);
    expect(save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        step,
        base,
        viewer,
        files: [{ path: file, hash: contentHash('reviewed bytes') }],
      }),
    );
  },
);

const refused: [string, () => Promise<HostSaveAnswer>, string | undefined][] = [
  ['refusal', async () => ({ status: 'not_saved', code: 'policy_denied' }), 'policy_denied'],
  ['pending', async () => ({ status: 'pending' }), undefined],
  [
    'throw',
    async () => {
      throw new Error('secret provider text');
    },
    'save_authority_error',
  ],
  ['timeout', () => new Promise(() => {}), 'save_authority_timeout'],
  ['malformed', async () => ({ status: 'saved' }) as HostSaveAnswer, 'save_authority_invalid'],
  [
    'extra fields',
    async () => ({ status: 'saved', receipt: 'ok', allow: true }),
    'save_authority_invalid',
  ],
  ['blank receipt', async () => ({ status: 'saved', receipt: '  ' }), 'save_authority_invalid'],
];
it.each([
  'save_authority_error',
  'save_authority_timeout',
  'save_authority_invalid',
  'save_artifact_changed',
  'level_elsewhere',
])('rejects the host-supplied reserved code %s', async (code) => {
  const save = vi.fn<HostSave>(async () => ({ status: 'not_saved', code }));
  const f = await hostSaveFixture(save);
  f.put('plan/brief.md', 'draft\n');
  const head = f.head();
  const index = git(f.root, 'diff', '--cached');
  const result = await f.reviewed({ step: 'brief' });
  expect(result.body).toMatchObject({
    ok: false,
    status: 'not_saved',
    code: 'save_authority_invalid',
    detail: saveMessage('save_authority_invalid'),
  });
  expect(f.head()).toBe(head);
  expect(git(f.root, 'diff', '--cached')).toBe(index);
  expect(f.read('plan/brief.md')).toBe('draft\n');
  expect(save).toHaveBeenCalledTimes(1);
});

it.each(refused)(
  '%s refuses with no commit, no index change and no retry',
  async (_, answer, code) => {
    const save = vi.fn<HostSave>(answer);
    const f = await hostSaveFixture(save, { saveTimeoutMs: 10 });
    f.put('plan/brief.md', 'draft\n');
    git(f.root, 'add', 'plan/brief.md');
    const index = git(f.root, 'diff', '--cached');
    const head = f.head();
    const result = await f.reviewed({ step: 'plan' });
    expect(result.body).toMatchObject({
      ok: false,
      status: code ? 'not_saved' : 'pending',
      ...(code ? { code } : {}),
    });
    expect(result.body.detail).not.toContain('secret provider text');
    expect(f.head()).toBe(head);
    expect(git(f.root, 'diff', '--cached')).toBe(index);
    expect(f.read('plan/brief.md')).toBe('draft\n');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].signal.aborted).toBe(true);
  },
);

it.each(['saved', 'not_saved', 'pending'] as const)(
  'gates level bytes before publishing (%s), using the verified viewer',
  async (status) => {
    const save = vi.fn<HostSave>(async (input) => {
      expect(f.read('plan/agents.md')).toBe(before);
      expect(f.head()).toBe(head);
      expect(input).toMatchObject({ step: 'level', base: head, viewer });
      return status === 'saved'
        ? { status, receipt: 'host:level' }
        : status === 'pending'
          ? { status }
          : { status, code: 'settings_denied' };
    });
    const f = await hostSaveFixture(save);
    const head = f.head();
    const before = f.read('plan/agents.md');
    const result = await f.call('/api/level', {
      level: 'guide',
      viewer: { name: 'Forged Person' },
    });
    expect(save).toHaveBeenCalledTimes(1);
    if (status === 'saved') {
      expect(result.body.ok).toBe(true);
      expect(f.head()).not.toBe(head);
      expect(save.mock.calls[0]?.[0].files).toEqual([
        { path: 'plan/agents.md', hash: contentHash(f.read('plan/agents.md')) },
      ]);
    } else {
      expect(result.body.status).toBe(status);
      expect(f.head()).toBe(head);
      expect(f.read('plan/agents.md')).toBe(before);
    }
  },
);

it.each(['saved', 'not_saved', 'pending'] as const)(
  'gates Brand approval before its record appears (%s)',
  async (status) => {
    const save = vi.fn<HostSave>(async () => {
      expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
      return status === 'saved'
        ? { status, receipt: 'brand' }
        : status === 'pending'
          ? { status }
          : { status, code: 'denied' };
    });
    const f = await hostSaveFixture(save);
    const head = f.head();
    const brand = await brandPreview(f.root);
    const result = await f.call('/api/approve', {
      kind: 'brand',
      direction: brand.direction,
      fingerprint: brand.fingerprint,
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      step: 'brand-approval',
      base: head,
      viewer,
      files: [{ path: 'design/approval.json', hash: expect.stringMatching(/^[a-f0-9]{64}$/) }],
    });
    expect(f.head()).toBe(head);
    expect(existsSync(join(f.root, 'design/approval.json'))).toBe(status === 'saved');
    expect(result.status).toBe(status === 'saved' ? 201 : 409);
  },
);

it.each(['saved', 'not_saved', 'pending'] as const)(
  'gates Approve before changing its record or HEAD (%s)',
  async (status) => {
    const save = vi.fn<HostSave>(async () => {
      expect(f.read(file)).toBe(before);
      expect(f.head()).toBe(head);
      return status === 'saved'
        ? { status, receipt: 'approval' }
        : status === 'pending'
          ? { status }
          : { status, code: 'denied' };
    });
    const f = await hostSaveFixture(save);
    await prototypeRecord(f.root);
    const file = 'prototype/versions/C-001.json';
    const before = f.read(file);
    const head = f.head();
    const result = await f.call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      step: 'prototype-approval',
      base: head,
      viewer,
      files: [{ path: file, hash: expect.stringMatching(/^[a-f0-9]{64}$/) }],
    });
    expect(result.status).toBe(status === 'saved' ? 201 : 409);
    if (status === 'saved') {
      expect(f.head()).not.toBe(head);
      expect(save.mock.calls[0]?.[0].files[0]?.hash).toBe(contentHash(f.read(file)));
    } else {
      expect(f.head()).toBe(head);
      expect(f.read(file)).toBe(before);
    }
  },
);

it('refuses bytes or HEAD that change while the host decides', async () => {
  const save = vi.fn<HostSave>(async () => {
    f.put('plan/brief.md', 'newer draft');
    return { status: 'saved', receipt: 'old bytes' };
  });
  const f = await hostSaveFixture(save);
  const head = f.head();
  f.put('plan/brief.md', 'reviewed');
  expect((await f.reviewed({ step: 'plan' })).body.code).toBe('save_artifact_changed');
  expect(f.head()).toBe(head);
  expect(f.read('plan/brief.md')).toBe('newer draft');
});

it('uses only catalog sentences, in English and Spanish, for reserved and opaque host codes', () => {
  vi.stubEnv('LANG', 'en');
  vi.stubEnv('LC_ALL', '');
  expect(saveMessage('save_authority_timeout')).toBe(
    'The host did not answer in time. Nothing was saved.',
  );
  expect(saveMessage('custom_policy')).toBe(
    'The host did not accept this save. Reason: custom_policy.',
  );
  vi.stubEnv('LANG', 'es');
  expect(saveMessage('save_authority_timeout')).toBe(
    'El anfitrión no respondió a tiempo. No se guardó nada.',
  );
  expect(saveMessage('custom_policy')).toBe(
    'El anfitrión no aceptó este guardado. Motivo: custom_policy.',
  );
});
