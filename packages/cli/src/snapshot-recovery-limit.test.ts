import type { Scene } from '@buffcore/config';
import { afterEach, expect, it, vi } from 'vitest';
import { ConnectionRefused } from './commands/prototype/browser.ts';
import type { Run } from './commands/prototype/scene.ts';
import {
  recoveryClock,
  SnapshotRecovery,
  SnapshotServerUnavailable,
} from './commands/prototype/snapshot-recovery.ts';

afterEach(() => vi.restoreAllMocks());

const scene = { key: 'home', surface: 'app' } as unknown as Scene;
const session = { get: async () => ({}) } as never;

it('a retry after a refused server ends at the run’s own scene limit, not a longer default', async () => {
  vi.spyOn(recoveryClock, 'now').mockReturnValue(0);
  vi.spyOn(recoveryClock, 'sleep').mockResolvedValue(undefined);
  let attempts = 0;
  const work = async (_browser: unknown, _scene: Scene, _run: Run, signal: AbortSignal) => {
    attempts++;
    if (attempts === 1) throw new ConnectionRefused('http://127.0.0.1:1');
    // The retry never finishes by itself: only its time limit ends it.
    await new Promise((_done, fail) => signal.addEventListener('abort', () => fail(signal.reason)));
  };
  const run = { sceneTimeout: 50, urls: { app: 'http://127.0.0.1:1' } } as unknown as Run;
  const started = performance.now();
  await expect(
    new SnapshotRecovery().load(session, scene, run, new AbortController().signal, work, {
      page: false,
      server: false,
    }),
  ).rejects.toBeInstanceOf(SnapshotServerUnavailable);
  expect(attempts).toBe(2);
  expect(performance.now() - started).toBeLessThan(2000);
});
