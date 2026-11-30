import { symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture } from './test/host-save-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
afterEach(clearHostSaves);

it('Prototype proposes every safe working change, with status, and saves only the person’s selection', async () => {
  const f = await hostSaveFixture();
  const modified = 'apps/app/src/prototype/store.ts';
  const deleted = 'packages/data/old.ts';
  for (const file of [modified, deleted]) f.put(file, 'Before the turn');
  git(f.root, 'add', modified, deleted);
  git(f.root, 'commit', '-qm', 'Source base');
  const snapshot = `prototype/snapshots/${f.head()}/report.json`;
  const added = [
    'design/components/Card.tsx',
    'apps/app/src/prototype/scenes.ts',
    'data/seed.json',
    'packages/build/src/index.ts',
  ];
  const selected = [modified, deleted, snapshot, ...added].sort();
  unlinkSync(join(f.root, deleted));
  for (const file of [modified, snapshot, ...added]) f.put(file, 'Written by the turn');
  // Exercise staged additions as well as untracked files.
  git(f.root, 'add', added[0] as string);
  const excluded = [
    '.env.local',
    'nested/.ENV.example',
    'private.key',
    'nested/cert.pem',
    'protected.ts',
    'buffcore.config.ts',
    '.ape/turn.json',
    'node_modules/pkg/index.js',
    'apps/app/dist/bundle.js',
    'coverage/index.html',
    '.turbo/cache.json',
  ];
  for (const file of excluded.filter((path) => path !== 'buffcore.config.ts'))
    f.put(file, 'Synthetic excluded fixture');
  const head = f.head();
  const preview = await f.call('/api/save', { step: 'prototype' });
  expect(preview.body).toMatchObject({ ok: false, preview: selected, candidates: selected });
  expect(preview.body.kinds).toEqual({
    [modified]: 'modify',
    [deleted]: 'delete',
    [snapshot]: 'add',
    ...Object.fromEntries(added.map((file) => [file, 'add'])),
  });
  expect(f.head()).toBe(head);
  const files = selected.filter((file) => file !== modified);
  const review = await f.call('/api/save', { step: 'prototype', files });
  const saved = await f.call('/api/save', {
    step: 'prototype',
    files,
    fingerprint: review.body.fingerprint,
  });
  expect(saved.body).toMatchObject({ ok: true, files });
  expect(
    git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n'),
  ).toEqual(files);
  expect(git(f.root, 'show', `HEAD:${modified}`)).toBe('Before the turn');
  expect(git(f.root, 'ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(deleted);
});

it('accepts a large reviewed path set beyond the old count and transport limits', async () => {
  const f = await hostSaveFixture();
  const files = Array.from({ length: 2001 }, (_, index) => `data/unchanged-source-${index}.ts`);
  const result = await f.call('/api/save', { step: 'prototype', files });
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ ok: true, files: [] });
});

it('Prototype leaves linked paths out of the proposal without hiding safe sources', async () => {
  const f = await hostSaveFixture();
  const outside = await hostSaveFixture();
  outside.put('source/store.ts', 'Outside source');
  symlinkSync(
    join(outside.root, 'source'),
    join(f.root, 'linked'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  try {
    f.put('store.ts', 'Safe source');
    const result = await f.call('/api/save', { step: 'prototype' });
    expect(result.body).toMatchObject({ preview: ['store.ts'], candidates: ['store.ts'] });
    const refused = await f.call('/api/save', { step: 'prototype', files: ['linked/store.ts'] });
    expect(refused.body.ok).toBe(false);
    expect(refused.body.detail).toMatch(/link|outside/i);
    expect((await f.call('/api/save', { step: 'prototype', files: ['../source.ts'] })).status).toBe(
      400,
    );
  } finally {
    unlinkSync(join(f.root, 'linked'));
  }
});
