import { afterEach, expect, it, vi } from 'vitest';
import { automaticSave } from './commands/ui/autopilot-loop.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture, viewer } from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
afterEach(clearHostSaves);

it('omits committed protected step artifacts even when working policy removes their protection', async () => {
  const f = await hostSaveFixture();
  f.put(
    'buffcore.config.ts',
    "export default { agents: { protected: ['/plan/brief.md'], hidden: [], owners: [] } };\n",
  );
  git(f.root, 'add', 'buffcore.config.ts');
  git(f.root, 'commit', '-qm', 'Protected brief');
  f.put(
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };\n',
  );
  f.put('plan/brief.md', 'Protected draft');
  f.put('plan/roadmap.md', 'Unprotected plan');
  const result = await f.call('/api/save', { step: 'brief' });
  expect(result.body.candidates).toEqual(['plan/roadmap.md']);
  // The protected brief stays out; the brief's save takes the other changed planning file.
  expect(result.body.files ?? result.body.preview).toEqual(['plan/roadmap.md']);
});

it('refuses a crafted protected-file preview/confirm and leaves main and staging unchanged', async () => {
  const f = await hostSaveFixture();
  f.put('protected.ts', 'Protected draft');
  const head = f.head();
  const index = git(f.root, 'ls-files', '--stage');
  const body = { step: 'brand', files: ['protected.ts'] };
  const preview = await f.call('/api/save', body);
  const result = await f.call('/api/save', {
    ...body,
    fingerprint: preview.body.fingerprint ?? 'a'.repeat(64),
  });
  expect(f.head()).toBe(head);
  expect(git(f.root, 'ls-files', '--stage')).toBe(index);
  expect(preview.body).toMatchObject({
    ok: false,
    detail: expect.stringContaining('protected paths'),
  });
  expect(result.body).toMatchObject({
    ok: false,
    detail: expect.stringContaining('protected paths'),
  });
});

it.each([
  ['brief', 'plan/Brief.md'],
  ['plan', 'plan/Roadmap.md'],
  ['journeys', 'plan/Journeys.md'],
])('%s owns case variants and commits the original Git path %s', async (step, file) => {
  const f = await hostSaveFixture();
  f.put(file, 'Case variant draft');
  const preview = await f.call('/api/save', { step });
  expect(preview.body.preview).toEqual([file]);
  const saved = await f.call('/api/save', {
    step,
    files: [file],
    fingerprint: preview.body.fingerprint,
  });
  expect(saved.body).toMatchObject({ ok: true, files: [file] });
  expect(git(f.root, 'show', `HEAD:${file}`)).toBe('Case variant draft');
});

it.each(['brand', 'prototype'] as const)(
  'Autopilot %s keeps server defaults and leaves personal files and earlier snapshots',
  async (step) => {
    const f = await hostSaveFixture();
    const own = step === 'brand' ? 'design/current.ts' : 'prototype/current.ts';
    const other = ['friction.md', 'prototype/snapshots/earlier/report.json'];
    f.put(own, 'Step draft');
    for (const file of other) f.put(file, 'Leave this here');
    const chat = new ChatStore(f.root).create({ page: step, work: 'design' }, 'claude');
    await automaticSave(f.root, step, chat, { identity: { viewer }, hosted: true }, () => true);
    expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(own);
    expect(git(f.root, 'status', '--porcelain', '--untracked-files=all')).toContain(
      '?? friction.md',
    );
    expect(git(f.root, 'status', '--porcelain', '--untracked-files=all')).toContain(
      `?? ${other[1]}`,
    );
  },
);
