import { runSeeds } from '@buffcore/db';
import type { Composition } from '@buffcore/server';
import { createTestApp } from '@buffcore/server/testing';
import { beforeEach, expect, it, vi } from 'vitest';
import { closeAuth } from './identity/auth.ts';
import { createProductTestApp } from './testing.ts';

vi.mock('@buffcore/db', async (original) => ({
  ...(await original<typeof import('@buffcore/db')>()),
  runSeeds: vi.fn(),
}));
vi.mock('@buffcore/server/testing', async (original) => ({
  ...(await original<typeof import('@buffcore/server/testing')>()),
  createTestApp: vi.fn(),
}));
vi.mock('./identity/auth.ts', () => ({ closeAuth: vi.fn() }));

const close = vi.fn();
const composition = {} as Composition;
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createTestApp).mockResolvedValue({
    app: { orm: { em: { fork: vi.fn() } }, seedSets: () => [] },
    close,
  } as unknown as Awaited<ReturnType<typeof createTestApp>>);
});

// The test kit runs the step on every close, a start that fails part way included
// (packages/server/src/testing-cleanup.test.ts).
it("gives the test kit the sign-in library's close step", async () => {
  const t = await createProductTestApp(composition);
  expect(createTestApp).toHaveBeenCalledWith(expect.objectContaining({ close: closeAuth }));
  await t.close();
  expect(close).toHaveBeenCalledOnce();
});

it('closes a failed seed setup and keeps the seed error, even when closing fails too', async () => {
  const error = new Error('seed failed');
  vi.mocked(runSeeds).mockRejectedValueOnce(error);
  close.mockRejectedValueOnce(new Error('close failed'));
  await expect(createProductTestApp(composition)).rejects.toBe(error);
  expect(close).toHaveBeenCalledOnce();
});
