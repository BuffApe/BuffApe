import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { lockPort, playgroundRun } from './test/playground-run-lock.ts';

const root = `/tmp/playground-lock-test-${process.pid}`;

it('lets one run in at a time', async () => {
  const events: string[] = [];
  const work = (name: string) => async () => {
    events.push(`${name} in`);
    await new Promise((done) => setTimeout(done, 300));
    events.push(`${name} out`);
  };
  await Promise.all([playgroundRun(root, work('a')), playgroundRun(root, work('b'))]);
  expect(events).toHaveLength(4);
  expect(events[1]).toBe(`${events[0]?.split(' ')[0]} out`);
});

it('is never blocked by an empty lock folder a killed run left (the earlier lock)', async () => {
  const key = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16);
  const left = join(tmpdir(), `ape-playground-run-${key}`);
  mkdirSync(left, { recursive: true });
  try {
    const started = Date.now();
    expect(await playgroundRun(root, async () => 'ran')).toBe('ran');
    expect(Date.now() - started).toBeLessThan(5_000);
  } finally {
    rmSync(left, { recursive: true, force: true });
  }
}, 10_000);

it('is free at once after a holder dies hard, before writing anything', async () => {
  const script = `require('net').createServer().listen(${lockPort(root)}, '127.0.0.1', () => console.log('held'))`;
  const holder = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
  await once(holder.stdout, 'data');
  holder.kill('SIGKILL');
  await once(holder, 'exit');
  const started = Date.now();
  expect(await playgroundRun(root, async () => 'ran')).toBe('ran');
  expect(Date.now() - started).toBeLessThan(5_000);
}, 30_000);
