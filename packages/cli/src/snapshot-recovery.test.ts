import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { missingScreenshots, newestReport } from './commands/prototype/report.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { inSnapshotFolder, snapshotRunFolder } from './commands/prototype/snapshot-storage.ts';
import { captureReviewProof, prototypeSource } from './commands/ui/prototype-review.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });
afterEach(clearManualSnapshots);

it('removes an orphan partial run without removing another live writer', async () => {
  const f = await manualSnapshotFixture();
  const dir = join(f.root, 'prototype/snapshots');
  const commit = f.git('rev-parse', '--short', 'HEAD');
  const report = { commit, createdAt: '2026-11-15T00:00:00.000Z', scenes: [], problems: [] };
  f.put(`prototype/snapshots/${commit}/report.json`, JSON.stringify(report));
  const orphan = `${commit}.run-11111111-1111-1111-1111-111111111111`;
  f.put(`prototype/snapshots/${orphan}/snapshot/partial.png`, 'orphan');
  let ready!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const id = '22222222-2222-2222-2222-222222222222';
  const writing = inSnapshotFolder(dir, commit, id, async (out) => {
    await writeFile(join(out, 'partial.png'), 'live');
    ready();
    await gate;
    throw new Error('stop');
  });
  await entered;
  expect(await newestReport(f.root)).toEqual(report);
  expect(existsSync(join(dir, orphan))).toBe(false);
  expect(
    await readFile(join(snapshotRunFolder(dir, commit, id), 'snapshot/partial.png'), 'utf8'),
  ).toBe('live');
  const stopped = expect(writing).rejects.toThrow('stop');
  release();
  await stopped;
  expect(await readdir(dir)).toEqual([commit]);
});

it('recovers a previous snapshot stranded by the older private-folder format', async () => {
  const f = await manualSnapshotFixture();
  const commit = f.git('rev-parse', '--short', 'HEAD');
  const run = `${commit}.run-33333333-3333-3333-3333-333333333333`;
  const report = { commit, createdAt: '2026-11-15T00:00:00.000Z', scenes: [], problems: [] };
  const old = {
    'report.json': JSON.stringify(report),
    'data.json': '{"records":[]}',
    'photo.png': 'old bytes',
  };
  for (const [name, text] of Object.entries(old))
    f.put(`prototype/snapshots/${run}/previous/${name}`, text);
  expect(await newestReport(f.root)).toEqual(report);
  for (const [name, text] of Object.entries(old))
    expect(await readFile(join(f.root, 'prototype/snapshots', commit, name), 'utf8')).toBe(text);
  expect(await readdir(join(f.root, 'prototype/snapshots'))).toEqual([commit]);
});

const storage = new URL('./commands/prototype/snapshot-storage.ts', import.meta.url).href;
const readers = [
  'newest report',
  'screenshots',
  'studio source',
  'studio state',
  'review proof',
  'failed run',
] as const;

it.each(readers)('%s recovers a killed publish swap before using the snapshot', async (reader) => {
  const f = await manualSnapshotFixture();
  const commit = f.git('rev-parse', '--short', 'HEAD');
  const dir = join(f.root, 'prototype/snapshots');
  const report = {
    commit,
    createdAt: '2026-11-15T00:00:00.000Z',
    themes: [],
    locales: ['en'],
    scenes: [{ key: 'old', screenshots: { light: `${commit}/old.png` } }],
    problems: [],
  };
  const old = {
    'report.json': JSON.stringify(report),
    'data.json': '{"records":[]}',
    'old.png': 'complete old photo',
  };
  for (const [name, text] of Object.entries(old))
    f.put(`prototype/snapshots/${commit}/${name}`, text);
  const script = `
    const fs = require('node:fs');
    const promises = require('node:fs/promises');
    const { join } = require('node:path');
    const renamed = fs.renameSync;
    const renamedAsync = promises.rename;
    const boundary = to => { if (to.endsWith('previous')) process.exit(23); };
    fs.renameSync = (from, to) => { renamed(from, to); boundary(to); };
    promises.rename = async (from, to) => { await renamedAsync(from, to); boundary(to); };
    require('node:module').syncBuiltinESMExports();
    (async () => {
      const { inSnapshotFolder } = await import(${JSON.stringify(storage)});
      await inSnapshotFolder(${JSON.stringify(dir)}, ${JSON.stringify(commit)},
        '12345678-1234-1234-1234-123456789012', async out => {
          fs.writeFileSync(join(out, 'report.json'), 'unfinished replacement');
        });
    })().catch(error => { console.error(error); process.exit(1); });
  `;
  const child = spawn(process.execPath, ['--import', 'tsx', '-e', script], {
    cwd: f.root,
    env: snapshotEnvironment(),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let error = '';
  child.stderr?.on('data', (chunk) => {
    error += chunk;
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  expect(code, error).toBe(23);
  expect(existsSync(join(dir, commit))).toBe(false);
  expect((await readdir(dir)).some((name) => name.includes('.run-'))).toBe(true);

  if (reader === 'newest report') expect(await newestReport(f.root)).toEqual(report);
  if (reader === 'screenshots') expect(missingScreenshots(f.root, report.scenes)).toEqual([]);
  if (reader === 'studio source') expect(prototypeSource(f.root, 'C-001').dirty).toBe(false);
  if (reader === 'studio state') {
    await studioState(
      f.root,
      {
        product: 'Fixture',
        runner: f.runner,
        stack: new Stack(f.root, { app: '', admin: '', api: '' }),
        plan: () => ({ changes: [], seeds: [], prototypeHome: true }),
      },
      async () => [],
    )();
  }
  if (reader === 'review proof') {
    expect(
      captureReviewProof(
        { change: 'C-001', checkout: f.root, commit: f.git('rev-parse', 'HEAD'), dirty: false },
        `prototype/snapshots/${commit}`,
      ).fingerprint,
    ).toBeTruthy();
  }
  if (reader === 'failed run') {
    await expect(
      takeSnapshot({
        dir,
        commit,
        scene: 'missing',
        scenes: { scenes: [], flows: [] },
        locales: ['en'],
        urls: { app: '', admin: '' },
      }),
    ).rejects.toThrow('No scene');
  }
  for (const [name, text] of Object.entries(old))
    expect(await readFile(join(dir, commit, name), 'utf8')).toBe(text);
  expect(await readdir(dir)).toEqual([commit]);
});
