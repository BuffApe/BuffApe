import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { snapshotEnvironment } from './commands/prototype/snapshot-env.ts';
import { snapshotServers } from './commands/prototype/snapshot-servers.ts';
import { exitOnSignals } from './commands/prototype/snapshot-signals.ts';
import {
  fakeSurfaces,
  installed,
  type WorktreeFixture,
  worktreeFixture,
} from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

type Listener = () => void;
const NAMES = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const count = () => NAMES.map((name) => process.listenerCount(name));

/** The listeners a call added: signalling only those leaves the test runner's own alone. */
function added(before: Listener[][], name: (typeof NAMES)[number]) {
  const was = before[NAMES.indexOf(name)] as Listener[];
  return (process.listeners(name) as unknown as Listener[]).filter(
    (listener) => !was.includes(listener),
  );
}
const snapshotListeners = () =>
  NAMES.map((name) => process.listeners(name) as unknown as Listener[]);

describe('exitOnSignals', () => {
  it('cleans up once and exits with the conventional code of each signal', () => {
    for (const [name, code] of [
      ['SIGINT', 130],
      ['SIGTERM', 143],
      ['SIGHUP', 129],
    ] as const) {
      const before = snapshotListeners();
      const cleanup = vi.fn();
      const exit = vi.fn();
      const unhook = exitOnSignals(cleanup, exit);
      for (const listener of added(before, name)) listener();
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(code);
      unhook();
    }
  });

  it('exits even when the cleanup throws', () => {
    const before = snapshotListeners();
    const exit = vi.fn();
    const unhook = exitOnSignals(() => {
      throw new Error('cleanup failed');
    }, exit);
    expect(() => {
      for (const listener of added(before, 'SIGTERM')) listener();
    }).toThrow('cleanup failed');
    expect(exit).toHaveBeenCalledWith(143);
    unhook();
  });

  it('listens to nothing once released', () => {
    const before = count();
    const unhook = exitOnSignals(vi.fn(), vi.fn());
    expect(count()).toEqual(before.map((n) => n + 1));
    unhook();
    expect(count()).toEqual(before);
  });
});

describe('a signal while servers run', () => {
  let fixture: WorktreeFixture | undefined;
  afterEach(() => fixture?.remove());

  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it('takes the servers and everything they started down, at once', async () => {
    fixture = worktreeFixture(fakeSurfaces());
    installed(fixture.linked);
    const urls = {} as Record<string, string>;
    const servers = snapshotServers(
      fixture.linked,
      snapshotEnvironment(fixture.linked),
      urls as never,
    );
    await servers.prepare([
      { key: 'x', title: 'x', surface: 'admin', frame: 'phone', view: 'V', props: {} } as never,
    ]);
    const pids = ['admin', 'app'].map((name) =>
      Number(readFileSync(join(fixture?.linked as string, name, 'pid.txt'), 'utf8')),
    );
    expect(pids.every(alive)).toBe(true);
    const before = snapshotListeners();
    const exit = vi.fn();
    const unhook = exitOnSignals(() => servers.kill(), exit);
    for (const listener of added(before, 'SIGTERM')) listener();
    unhook();
    expect(exit).toHaveBeenCalledWith(143);
    for (let waited = 0; pids.some(alive) && waited < 100; waited++) await delay(100);
    expect(pids.some(alive)).toBe(false);
    expect(existsSync(join(fixture.linked, 'admin', 'pid.txt'))).toBe(true);
    await servers.stop();
  });
});
