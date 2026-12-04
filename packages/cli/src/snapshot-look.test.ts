import type { Page } from 'playwright-core';
import { beforeEach, expect, it, vi } from 'vitest';
import { openScene, sceneFrames, waitForScene } from './commands/prototype/browser.ts';
import { LookMoveFailed, sceneLookLoader } from './commands/prototype/scene-look.ts';

vi.mock('./commands/prototype/browser.ts', () => ({
  openScene: vi.fn(),
  sceneFrames: vi.fn(),
  waitForScene: vi.fn(),
}));

const load = vi.mocked(openScene);
const frames = vi.mocked(sceneFrames);
const drawn = vi.mocked(waitForScene);
const first = 'http://app.test/_scene?key=home&locale=en';
const next = 'http://app.test/_scene?key=home&locale=ar-XB';

beforeEach(() => {
  vi.resetAllMocks();
  load.mockResolvedValue(false);
  frames.mockResolvedValue([]);
  drawn.mockResolvedValue(false);
});

function fixture() {
  const evaluate = vi.fn().mockResolvedValue(true);
  const waitForFunction = vi.fn().mockResolvedValue(undefined);
  const page = { evaluate, waitForFunction } as unknown as Page;
  const fallback = vi.fn();
  return { evaluate, waitForFunction, page, fallback, show: sceneLookLoader(page, fallback) };
}

it('loads the first look and settles the exact later query without reloading', async () => {
  const { evaluate, waitForFunction, page, fallback, show } = fixture();
  await expect(show(first, 'en')).resolves.toBe(false);
  expect(evaluate).not.toHaveBeenCalled();
  await expect(show(next, 'ar-XB', 1_000)).resolves.toBe(false);
  expect(load).toHaveBeenCalledExactlyOnceWith(page, first, 'en', undefined, expect.any(Function));
  expect(waitForFunction).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function),
    { attr: 'data-scene-look', search: '?key=home&locale=ar-XB' },
    { timeout: 5_000 },
  );
  expect(drawn).toHaveBeenCalledExactlyOnceWith(page, 'ar-XB', {
    mediaWait: 1_000,
    readyWait: 5_000,
    unframed: true,
  });
  expect(fallback).not.toHaveBeenCalled();
});

const media = {
  'media late': { ready: false, failed: false, elapsed: 10_000 },
  'media failed': { ready: true, failed: true, elapsed: 10 },
  'media slow': { ready: true, failed: false, elapsed: 5_001 },
} as const;

it('moves in place after a first look whose media loaded well within the allowance', async () => {
  const { fallback, show } = fixture();
  load.mockImplementationOnce(async (_page, _url, _locale, _wait, onMedia) => {
    onMedia?.({ ready: true, failed: false, elapsed: 4_999 });
    return false;
  });
  await show(first, 'en');
  await expect(show(next, 'ar-XB')).resolves.toBe(false);
  expect(drawn).toHaveBeenCalledOnce();
  expect(fallback).not.toHaveBeenCalled();
  expect(load).toHaveBeenCalledOnce();
});

it.each([
  'framed scene',
  'unverified or older shell',
  'media late',
  'media failed',
  'media slow',
] as const)(
  'uses a full navigation without changing the current document for %s',
  async (reason) => {
    const { evaluate, page, fallback, show } = fixture();
    if (reason === 'framed scene')
      frames.mockResolvedValueOnce([
        { frame: {} as ReturnType<Page['mainFrame']>, index: 0, locale: 'en' },
      ]);
    if (reason === 'unverified or older shell') evaluate.mockResolvedValueOnce(false);
    if (reason in media)
      load.mockImplementationOnce(async (_page, _url, _locale, _wait, onMedia) => {
        onMedia?.(media[reason as keyof typeof media]);
        return false;
      });
    await show(first, 'en');
    await expect(show(next, 'ar-XB')).resolves.toBe(false);
    expect(evaluate).toHaveBeenCalledTimes(reason === 'unverified or older shell' ? 1 : 0);
    expect(drawn).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledOnce();
    expect(load).toHaveBeenLastCalledWith(page, next, 'ar-XB', undefined, expect.any(Function));
  },
);

it.each(['look mark times out', 'replaceState throws', 'new look fails to settle', 'head changes'])(
  'discards the context if the %s',
  async (reason) => {
    const { evaluate, waitForFunction, fallback, show } = fixture();
    const error = new Error(reason);
    if (reason === 'look mark times out') waitForFunction.mockRejectedValueOnce(error);
    if (reason === 'replaceState throws')
      evaluate
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce('css')
        .mockRejectedValueOnce(error);
    if (reason === 'new look fails to settle') drawn.mockRejectedValueOnce(error);
    if (reason === 'head changes')
      evaluate
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce('css')
        .mockResolvedValue(undefined);
    await show(first, 'en');
    await expect(show(next, 'ar-XB')).rejects.toBeInstanceOf(LookMoveFailed);
    expect(load).toHaveBeenCalledOnce();
    expect(fallback).not.toHaveBeenCalled();
  },
);
