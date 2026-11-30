import type { StudioState } from '@buffcore/contracts/workbench';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prototypeHomeRead, usePrototypeHome } from './prototype-home.ts';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { useStudio } from './useStudio.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe('the existing authenticated home fact', () => {
  it('keeps the app probe after a missed studio read and withdraws it on a real unknown answer', async () => {
    const facts: StudioState = { ...loopFacts(), appUrl: 'https://app.example.test' };
    facts.stack.answers = { app: true, admin: false, api: false };
    facts.stack.appFrame = 'blocked';
    facts.stack.appRecent = true;
    let failed = false;
    const fetch = vi.fn(async () =>
      failed ? Response.json({}, { status: 503 }) : Response.json(facts),
    );
    const f = renderHook(
      () => useStudio({ token: 'fixture', dark: false, onDark: () => {}, fetch, every: 20 }),
      { wrapper: LoopLocale },
    );
    await waitFor(() => expect(f.result.current.state?.appUrl).toBe(facts.appUrl));
    expect(f.result.current.state?.stack.appFrame).toBe('blocked');
    expect(f.result.current.state?.stack.appRecent).toBe(true);
    const known = structuredClone(facts);
    failed = true;
    await waitFor(() => expect(f.result.current.readFailed).toBe(true));
    expect(f.result.current.state?.appUrl).toBe(known.appUrl);
    expect(f.result.current.state?.stack.answers).toEqual(known.stack.answers);
    facts.appUrl = undefined;
    facts.stack.answers = undefined;
    facts.stack.appFrame = undefined;
    facts.stack.appRecent = undefined;
    failed = false;
    await waitFor(() => expect(f.result.current.readFailed).toBe(false));
    expect(f.result.current.state?.appUrl).toBeUndefined();
    expect(f.result.current.state?.stack.appFrame).toBeUndefined();
    expect(f.result.current.state?.stack.answers).toBeUndefined();
    expect(f.result.current.state?.stack.appRecent).toBeUndefined();
    f.unmount();
  });
  it('reads only the home flag through the existing state route and credentials', async () => {
    const fetch = vi.fn(async () => Response.json({ prototypeHome: true, private: 'not exposed' }));
    const headers = { 'x-ape-token': 'fixture' };
    const signal = new AbortController().signal;
    expect(await prototypeHomeRead(fetch, headers)(signal)).toBe(true);
    expect(fetch).toHaveBeenCalledWith('/api/state', { headers, signal });
  });
  it.each([false, undefined, 'unknown'])('does not infer a home from %j', async (prototypeHome) => {
    const read = prototypeHomeRead(async () => Response.json({ prototypeHome }), {});
    expect(await read(new AbortController().signal)).toBe(
      prototypeHome === false ? false : undefined,
    );
  });
  it('reports failed reads, missing homes and absent old-server facts honestly', async () => {
    for (const read of [
      async () => undefined,
      async () => {
        throw new Error('offline');
      },
    ]) {
      const f = renderHook(() => usePrototypeHome(read, 'one'));
      await waitFor(() => expect(f.result.current).toBe('failed'));
      f.unmount();
    }
    const missing = async () => false;
    const f = renderHook(() => usePrototypeHome(missing, 'one'));
    await waitFor(() => expect(f.result.current).toBe('missing'));
    f.unmount();
  });
  it('bounds hung reads and ignores results from cancelled and old identities', async () => {
    vi.useFakeTimers();
    let resolve: ((home: boolean) => void) | undefined;
    const read = vi.fn(
      () =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    const f = renderHook(({ id }) => usePrototypeHome(read, id), { initialProps: { id: 'one' } });
    const old = resolve;
    f.rerender({ id: 'two' });
    await act(async () => old?.(true));
    expect(f.result.current).toBe('loading');
    act(() => vi.advanceTimersByTime(10_000));
    expect(f.result.current).toBe('failed');
    await act(async () => resolve?.(true));
    expect(f.result.current).toBe('failed');
    f.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([true, false])(
    'retries a 503 and settles on an authoritative home answer of %s',
    async (home) => {
      vi.useFakeTimers();
      const fetch = vi.fn(async () => Response.json({ prototypeHome: home }));
      fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
      const read = prototypeHomeRead(fetch, {});
      const f = renderHook(() => usePrototypeHome(read, 'one'));
      await act(async () => vi.advanceTimersByTimeAsync(0));
      expect(f.result.current).toBe('failed');
      expect(fetch).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(f.result.current).toBe(home ? 'present' : 'missing');
      expect(fetch).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTimeAsync(20_000));
      expect(fetch).toHaveBeenCalledTimes(2);
      f.unmount();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('replaces a pending source retry on return and ignores its late answer', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const stale = Promise.withResolvers<boolean>();
    const fresh = Promise.withResolvers<boolean>();
    const read = vi.fn(async (_signal: AbortSignal): Promise<boolean | undefined> => fresh.promise);
    read.mockResolvedValueOnce(undefined).mockReturnValueOnce(stale.promise);
    const f = renderHook(() => usePrototypeHome(read, 'one'));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(f.result.current).toBe('failed');
    expect(read).toHaveBeenCalledTimes(2);
    act(() => {
      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(read.mock.calls[1]?.[0].aborted).toBe(true);
    expect(read).toHaveBeenCalledTimes(3);
    await act(async () => fresh.resolve(true));
    await act(async () => stale.resolve(false));
    expect(f.result.current).toBe('present');
  });
});
