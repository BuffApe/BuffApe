import { chmodSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture } from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(clearHostSaves);

it.each(['brief', 'plan', 'journeys'] as const)(
  '%s previews all 49 paths, defaults to every planning file and commits only the reviewed selection',
  async (step) => {
    const f = await hostSaveFixture();
    const changes = Array.from({ length: 43 }, (_, i) => `plan/changes/C-${i + 1}.md`);
    const files = [
      'plan/brief.md',
      'plan/roadmap.md',
      'plan/journeys.md',
      ...changes,
      'friction.md',
      // Planning files no single step owns: one chat writes across steps, so none is left behind.
      'plan/friction.md',
      'plan/requests/sign-in.md',
    ].sort();
    for (const file of files) f.put(file, `Person edited ${file}`);
    const head = f.head();
    const first = await f.call('/api/save', { step });
    expect(first.body.candidates).toEqual(files);
    // Every changed planning file, whichever planning step saves; never one outside plan/.
    const own = files.filter((file) => file.startsWith('plan/'));
    expect(first.body).toMatchObject({ ok: false, preview: own, fingerprint: expect.any(String) });
    expect(f.head()).toBe(head);
    const selected = own.slice(0, 1);
    const preview = await f.call('/api/save', { step, files: selected });
    const path = selected[0];
    if (!path) throw new Error('Missing selected file');
    f.put(path, 'New content after review');
    const stale = await f.call('/api/save', {
      step,
      files: selected,
      fingerprint: preview.body.fingerprint,
    });
    expect(stale.body.ok).toBe(false);
    expect(stale.body.fingerprint).not.toBe(preview.body.fingerprint);
    expect(f.head()).toBe(head);
    const saved = await f.call('/api/save', {
      step,
      files: selected,
      fingerprint: stale.body.fingerprint,
    });
    expect(saved.body).toMatchObject({ ok: true, files: selected });
    expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(
      selected[0],
    );
    expect(git(f.root, 'log', '-1', '--format=%s')).toBe(`${step}: saved from the studio (1 file)`);
    expect(git(f.root, 'diff', '--cached', '--name-only')).toBe('');
  },
);

it('lists an old untracked snapshot unticked, includes current snapshots, and lets the person select the old one', async () => {
  const f = await hostSaveFixture();
  const tracked = 'prototype/snapshots/tracked/report.json';
  f.put(tracked, 'Original snapshot');
  git(f.root, 'add', tracked);
  git(f.root, 'commit', '-qm', 'Tracked snapshot');
  f.put(tracked, 'Person edited this tracked snapshot');
  const old = 'prototype/snapshots/0123456789012345678901234567890123456789/report.json';
  const current = `prototype/snapshots/${f.head()}/report.json`;
  f.put(old, '{}');
  f.put(current, '{}');
  f.put('prototype/home.tsx', 'Person wrote this');
  const preview = await f.call('/api/save', { step: 'prototype' });
  expect(preview.body.candidates).toEqual([old, current, tracked, 'prototype/home.tsx'].sort());
  expect(preview.body.preview).toEqual([current, tracked, 'prototype/home.tsx'].sort());
  expect(preview.body.earlierSnapshots).toEqual([old]);
  const selected = await f.call('/api/save', { step: 'prototype', files: [old] });
  const saved = await f.call('/api/save', {
    step: 'prototype',
    files: [old],
    fingerprint: selected.body.fingerprint,
  });
  expect(saved.body).toMatchObject({ ok: true, files: [old] });
  expect(git(f.root, 'show', `HEAD:${old}`)).toBe('{}');
});

it('plan/not-this.md is ticked by default in every planning step, not only Brief', async () => {
  const f = await hostSaveFixture();
  f.put('plan/brief.md', 'Person edited the brief');
  f.put('plan/not-this.md', '- No advertising');
  const brief = await f.call('/api/save', { step: 'brief' });
  expect(brief.body).toMatchObject({ ok: false, preview: ['plan/brief.md', 'plan/not-this.md'] });
  const roadmap = await f.call('/api/save', { step: 'plan' });
  expect(roadmap.body.candidates).toContain('plan/not-this.md');
  expect(roadmap.body.preview).toContain('plan/not-this.md');
});

it.each(['brief', 'plan', 'journeys', 'structure', 'brand', 'prototype', 'build', 'release'])(
  'names the %s step and file count through the real server',
  async (step) => {
    const f = await hostSaveFixture();
    const files = ['plan/brief.md', 'plan/journeys.md'];
    for (const file of files) f.put(file, 'Person selected this');
    const preview = await f.call('/api/save', { step, files });
    expect(preview.body).toMatchObject({ ok: false, preview: files });
    const result = await f.call('/api/save', {
      step,
      files,
      fingerprint: preview.body.fingerprint,
    });
    expect(result.body.ok).toBe(true);
    expect(git(f.root, 'log', '-1', '--format=%s')).toBe(
      `${step}: saved from the studio (2 files)`,
    );
  },
);

it('Prototype selects changed sources beyond the screen inventory, including API, package and personal files', async () => {
  const f = await hostSaveFixture();
  const selected = ['apps/app/src/screens/Home.tsx', 'prototype/home.tsx'];
  const deleted = 'apps/app/src/screens/Deleted.tsx';
  f.put(deleted, 'Old view');
  git(f.root, 'add', deleted);
  git(f.root, 'commit', '-qm', 'View before deletion');
  unlinkSync(join(f.root, deleted));
  const other = ['apps/api/src/server.ts', 'packages/jobs/src/run.ts', 'friction.md'];
  for (const file of [...selected, ...other]) f.put(file, 'Person edited this file');
  f.put('apps/app/src/i18n/en.ts', 'export default {};');
  const preview = await f.call('/api/save', { step: 'prototype' });
  expect(preview.body.preview).toEqual(
    [deleted, ...selected, ...other, 'apps/app/src/i18n/en.ts'].sort(),
  );
  expect(preview.body.kinds[deleted]).toBe('delete');
  expect(preview.body.candidates).toEqual(
    [deleted, ...selected, ...other, 'apps/app/src/i18n/en.ts'].sort(),
  );
});

it('refreshes the real index before post-commit runs, retaining distinct personal staging', async () => {
  const f = await hostSaveFixture();
  f.put('plan/brief.md', 'Brief');
  f.put('personal.txt', 'Person staged this');
  git(f.root, 'add', 'personal.txt');
  f.put(
    '.no-hooks/post-commit',
    '#!/bin/sh\nunset GIT_INDEX_FILE\ngit diff --cached --name-status > .git/observed-index\n',
  );
  chmodSync(join(f.root, '.no-hooks/post-commit'), 0o755);
  // A Save stops while a hook in the checkout is not committed (save-hooks.ts); personal.txt stays staged.
  git(f.root, 'add', '.no-hooks/post-commit');
  git(
    f.root,
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-qm',
    'hook',
    '--',
    '.no-hooks/post-commit',
  );
  const preview = await f.call('/api/save', { step: 'brief' });
  const saved = await f.call('/api/save', {
    step: 'brief',
    files: preview.body.preview,
    fingerprint: preview.body.fingerprint,
  });
  expect(saved.body.ok).toBe(true);
  expect(readFileSync(join(f.root, '.git/observed-index'), 'utf8').trim()).toBe('A\tpersonal.txt');
  expect(git(f.root, 'diff', '--cached', '--name-status')).toBe('A\tpersonal.txt');
});
