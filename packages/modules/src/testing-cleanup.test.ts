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

it('closes a failed seed setup even when closing auth also fails', async () => {
  const error = new Error('seed failed');
  vi.mocked(runSeeds).mockRejectedValueOnce(error);
  vi.mocked(closeAuth).mockRejectedValueOnce(new Error('auth close failed'));
  await expect(createProductTestApp(composition)).rejects.toBe(error);
  expect(closeAuth).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

it('closes the test app even when closing auth fails on close()', async () => {
  const t = await createProductTestApp(composition);
  const error = new Error('auth close failed');
  vi.mocked(closeAuth).mockRejectedValueOnce(error);
  await expect(t.close()).rejects.toBe(error);
  expect(close).toHaveBeenCalledOnce();
});
