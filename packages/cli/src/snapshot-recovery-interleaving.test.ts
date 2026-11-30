import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { recoverSnapshots } from './commands/prototype/snapshot-storage.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

const storage = new URL('./commands/prototype/snapshot-storage.ts', import.meta.url).href;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 20_000 });
afterEach(clearManualSnapshots);

function files(commit: string, day: string, value: string) {
  return {
    'report.json': JSON.stringify({
      commit,
      createdAt: `2026-11-${day}T00:00:00.000Z`,
      scenes: [{ key: 'photo', screenshots: { light: `${commit}/photo.png` } }],
      problems: [],
    }),
    'data.json': JSON.stringify({ records: [value] }),
    'photo.png': value,
  };
}

function publisher(root: string, commit: string, first: boolean) {
  const marker = join(root, 'published');
  const script = `
    const fs = require('node:fs');
    const { join } = require('node:path');
    const rename = fs.renameSync;
    let moves = 0;
    fs.renameSync = (from, to) => {
      rename(from, to);
      moves++;
      if (!${first} && moves === 1) process.exit(23);
      if (${first} && moves === 2) {
        fs.writeFileSync(${JSON.stringify(marker)}, 'published');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
      }
    };
    require('node:module').syncBuiltinESMExports();
    (async () => {
      const { inSnapshotFolder } = await import(${JSON.stringify(storage)});
      await inSnapshotFolder(${JSON.stringify(join(root, 'prototype/snapshots'))},
        ${JSON.stringify(commit)}, ${JSON.stringify(first ? '11111111-1111-1111-1111-111111111111' : '99999999-9999-9999-9999-999999999999')},
        async out => {
          for (const [name, text] of Object.entries(${JSON.stringify(files(commit, first ? '02' : '03', first ? 'NEW' : 'UNPUBLISHED'))}))
            fs.writeFileSync(join(out, name), text);
          await new Promise(resolve => { process.once('message', resolve); process.send('ready'); });
        });
    })().catch(error => { console.error(error); process.exit(1); });
  `;
  const child = spawn(process.execPath, ['--import', 'tsx', '-e', script], {
    cwd: root,
    env: snapshotEnvironment(),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let error = '';
  child.stderr?.on('data', (chunk) => {
    error += chunk;
  });
  const closed = new Promise<number | null>((resolve) => {
    child.once('close', resolve);
  });
  const ready = new Promise<void>((resolve, reject) => {
    child.once('message', () => resolve());
    child.once('error', reject);
    void closed.then((code) => {
      reject(new Error(`Publisher exited before ready: ${code}: ${error}`));
    });
  });
  return { child, closed, ready, marker };
}

async function stop(child: ChildProcess, closed: Promise<number | null>) {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await closed;
}

it('does not let an incomplete candidate displace a complete backup', async () => {
  const f = await manualSnapshotFixture();
  const commit = f.git('rev-parse', '--short', 'HEAD');
  const dir = join(f.root, 'prototype/snapshots');
  const older = `${commit}.run-11111111-1111-1111-1111-111111111111`;
  const incomplete = `${commit}.run-99999999-9999-9999-9999-999999999999`;
  const expected = files(commit, '02', 'COMPLETE');
  for (const [name, text] of Object.entries(expected))
    f.put(`prototype/snapshots/${older}/previous/${name}`, text);
  f.put(`prototype/snapshots/${incomplete}/previous/report.json`, '{"createdAt":"2026-11-03');
  recoverSnapshots(dir);
  for (const [name, text] of Object.entries(expected))
    expect(await readFile(join(dir, commit, name), 'utf8')).toBe(text);
  expect(await readdir(dir)).toEqual([commit]);
});

it.each(['missing', 'complete'] as const)(
  'two interrupted publishers recover safely with a %s current snapshot',
  async (current) => {
    const f = await manualSnapshotFixture();
    const commit = f.git('rev-parse', '--short', 'HEAD');
    const dir = join(f.root, 'prototype/snapshots');
    for (const [name, text] of Object.entries(files(commit, '01', 'OLD')))
      f.put(`prototype/snapshots/${commit}/${name}`, text);
    const a = publisher(f.root, commit, true);
    let b: ReturnType<typeof publisher> | undefined;
    try {
      await a.ready;
      b = publisher(f.root, commit, false);
      await b.ready;
      a.child.send('publish');
      await vi.waitFor(
        () => {
          expect(existsSync(a.marker)).toBe(true);
        },
        { timeout: 10_000 },
      );
      b.child.send('publish');
      expect(await b.closed).toBe(23);
      await stop(a.child, a.closed);
      expect(existsSync(join(dir, commit))).toBe(false);
      const runs = await readdir(dir);
      expect(runs).toHaveLength(2);
      expect(
        await readFile(
          join(
            dir,
            runs.find((name) => name.includes('11111111')) ?? 'missing',
            'previous/data.json',
          ),
          'utf8',
        ),
      ).toContain('OLD');
      expect(
        await readFile(
          join(
            dir,
            runs.find((name) => name.includes('99999999')) ?? 'missing',
            'previous/data.json',
          ),
          'utf8',
        ),
      ).toContain('NEW');
      const expected =
        current === 'complete' ? files(commit, '01', 'CURRENT') : files(commit, '02', 'NEW');
      if (current === 'complete')
        for (const [name, text] of Object.entries(expected))
          f.put(`prototype/snapshots/${commit}/${name}`, text);
      recoverSnapshots(dir);
      for (const [name, text] of Object.entries(expected))
        expect(await readFile(join(dir, commit, name), 'utf8')).toBe(text);
      expect(await readdir(dir)).toEqual([commit]);
    } finally {
      await stop(a.child, a.closed);
      if (b) await stop(b.child, b.closed);
    }
  },
);
