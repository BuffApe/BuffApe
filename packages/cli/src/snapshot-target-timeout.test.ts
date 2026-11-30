import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readReleaseProofAsync } from './commands/ui/release-fact.ts';

// A Git that never answers: it settles only when the caller gave it a timeout (HOT93).
const stub = vi.hoisted(() => ({
  answers: (_args: readonly string[]): string | undefined => undefined,
}));
vi.mock('./commands/safe-git.ts', async (original) => ({
  ...(await original<typeof import('./commands/safe-git.ts')>()),
  hostGit: (_cwd: string, args: readonly string[], options: { timeout?: number } = {}) => {
    const answer = stub.answers(args);
    if (answer !== undefined) return Promise.resolve(answer);
    return new Promise<string>((_done, fail) => {
      if (options.timeout)
        setTimeout(
          () => fail(Object.assign(new Error('timed out'), { killed: true })),
          options.timeout,
        );
    });
  },
}));

let dir = '';
beforeEach(() => {
  vi.useFakeTimers();
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-hang-')));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('the release proof reads Git with a timeout', () => {
  it('answers unread when the checkout lookup never answers', async () => {
    stub.answers = () => undefined;
    const read = readReleaseProofAsync(dir);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await read).toEqual({ unread: true });
  });

  it("answers unread when main's definition never answers", async () => {
    const root = dir;
    stub.answers = (args) =>
      args[0] === 'rev-parse' && args[1] === '--show-toplevel'
        ? root
        : args[0] === 'worktree'
          ? `worktree ${root}\0HEAD ${'a'.repeat(40)}\0branch refs/heads/main\0\0`
          : undefined;
    const read = readReleaseProofAsync(dir);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await read).toEqual({ unread: true });
  });
});
