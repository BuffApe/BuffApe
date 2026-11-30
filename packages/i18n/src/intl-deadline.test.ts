import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ installIntl: vi.fn() }));
vi.mock('./intl-platform', () => platform);

async function startNative() {
  vi.resetModules();
  vi.stubGlobal('Intl', {});
  vi.stubGlobal('navigator', { product: 'ReactNative' });
  return (await import('./ensure-intl.ts')).ensureIntl;
}

beforeEach(() => {
  vi.useFakeTimers();
  platform.installIntl.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('stops waiting after 8 s for a polyfill import that never settles, with one warning', async () => {
  platform.installIntl.mockReturnValue(new Promise(() => {}));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const ensureIntl = await startNative();

  let done = false;
  void ensureIntl(['en', 'es'], {})?.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(7_999);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toBe(true);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('lets a late load finish without a second warning, a crash or a second install', async () => {
  const late = Promise.withResolvers<void>();
  platform.installIntl.mockReturnValue(late.promise);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const ensureIntl = await startNative();

  void ensureIntl(['en'], {});
  await vi.advanceTimersByTimeAsync(8_000);
  vi.unstubAllGlobals();
  vi.stubGlobal('navigator', { product: 'ReactNative' });
  late.resolve();
  await vi.advanceTimersByTimeAsync(0);

  expect(warn).toHaveBeenCalledTimes(1);
  expect(platform.installIntl).toHaveBeenCalledTimes(1);
  expect(ensureIntl(['en'], {})).toBeUndefined();
  expect(platform.installIntl).toHaveBeenCalledTimes(1);
});

it('is unaffected when the load settles in time', async () => {
  platform.installIntl.mockResolvedValue(undefined);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const ensureIntl = await startNative();

  await ensureIntl(['en'], {});
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(warn).not.toHaveBeenCalled();
});

it('gives the timeout warning only when the platform install warns after the deadline', async () => {
  const late = Promise.withResolvers<void>();
  let warnLate: (error: unknown) => void = () => {};
  platform.installIntl.mockImplementation((_l, _d, warnFn) => {
    warnLate = warnFn;
    return late.promise;
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const ensureIntl = await startNative();

  void ensureIntl(['en'], {});
  await vi.advanceTimersByTimeAsync(8_000);
  warnLate(new Error('Intl locale data is missing for en'));
  late.resolve();
  await vi.advanceTimersByTimeAsync(0);

  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]?.[1])).toContain('not loaded after 8 s');
});
