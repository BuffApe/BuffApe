import { afterEach, expect, it, vi } from 'vitest';
import type { PrototypeSource } from './commands/ui/prototype-review.ts';
import { SnapshotSessions } from './commands/ui/prototype-snapshot-session.ts';
import { Runner } from './commands/ui/runner.ts';
import { runPrototypeSnapshot } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

const source: PrototypeSource = {
  change: 'C-001',
  checkout: '/product',
  commit: 'a'.repeat(40),
  dirty: false,
} as PrototypeSource;

vi.mock('./commands/ui/server.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/server.ts')>()),
  runPrototypeSnapshot: vi.fn(),
}));
vi.mock('./commands/ui/prototype-review.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/prototype-review.ts')>()),
  prototypeSource: () => source,
  captureReviewProof: () => ({ change: 'C-001', checkout: '/product', commit: source.commit }),
  localSnapshotResult: () => ({ scenes: 3 }),
}));
afterEach(() => vi.clearAllMocks());

async function snapshot(state: 'passed' | 'failed', scenes?: string[]) {
  const onFullSnapshot = vi.fn();
  vi.mocked(runPrototypeSnapshot).mockResolvedValue({
    state,
    files: ['prototype/snapshots/abc1234'],
  } as unknown as Awaited<ReturnType<typeof runPrototypeSnapshot>>);
  const sessions = new SnapshotSessions({
    stack: new Stack('/product', { app: '', admin: '', api: '' }),
    runner: new Runner('/product'),
    onFullSnapshot,
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  sessions.start(source, false, scenes);
  await new Promise((done) => setTimeout(done, 10));
  return onFullSnapshot;
}

it('starts the critique once after a passing full snapshot', async () => {
  const critique = await snapshot('passed');
  expect(critique).toHaveBeenCalledTimes(1);
  expect(critique).toHaveBeenCalledWith(source, 'prototype/snapshots/abc1234');
});

it('does not start it after a failing or a one-scene snapshot', async () => {
  expect(await snapshot('failed')).not.toHaveBeenCalled();
  expect(await snapshot('passed', ['home'])).not.toHaveBeenCalled();
});
