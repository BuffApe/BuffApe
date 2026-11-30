import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';
import { useStudio } from './useStudio.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '', '#');
});
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const commit = 'b'.repeat(40);
const source = { change: 'C-001', checkout: 'fixture/notes', commit, dirty: false };

it('clears the held studio answer at the three-minute limit and keeps counting from the last answer', async () => {
  let up = true;
  const fetch = vi.fn(async () =>
    up ? Response.json(loopFacts()) : Response.json({}, { status: 503 }),
  );
  const props = { token: 't', fetch, every: 1000, dark: false, onDark: vi.fn() };
  const hook = renderHook(() => useStudio(props));
  await tick();
  expect(hook.result.current.state?.product.name).toBe('Loop product');
  up = false;
  await tick(179_000);
  expect(hook.result.current.state?.product.name).toBe('Loop product');
  await tick(2000);
  expect(hook.result.current.state).toBeNull();
  expect(hook.result.current.age).toBe(3);
  await tick(120_000);
  expect(hook.result.current.age).toBe(5);
});

it('clears the held Prototype answer at the three-minute limit and reports the minutes', async () => {
  let up = true;
  const snapshot = vi.fn(async (_request: { action: string }) =>
    up ? { status: 'idle' as const, source } : undefined,
  );
  const hook = renderHook(() =>
    usePrototypeSnapshot({ snapshot }, null, source.change, true, 1000),
  );
  await tick();
  expect(hook.result.current.reply?.source).toEqual(source);
  up = false;
  await tick(179_000);
  expect(hook.result.current.reply?.source).toEqual(source);
  expect(hook.result.current.silent).toBeUndefined();
  await tick(2000);
  expect(hook.result.current.reply).toBeUndefined();
  expect(hook.result.current.silent).toBe(3);
  expect(hook.result.current.loading).toBe(false);
  hook.unmount();
});

it('explains a Prototype poll that is down for minutes while the studio answers', async () => {
  let failed = false;
  window.history.replaceState(null, '', '#/prototype');
  const fetch = vi.fn(async (path: RequestInfo | URL) => {
    if (path === '/api/studio') return Response.json(loopFacts());
    if (path === '/api/prototype/snapshot')
      return failed
        ? Response.json({}, { status: 503 })
        : Response.json({ status: 'idle', source });
    if (path === '/api/state') return Response.json({ prototypeHome: false });
    return Response.json({}, { status: 404 });
  });
  render(
    <LoopLocale>
      <StudioApp token="p" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
  await tick();
  expect(screen.getByText(commit, { selector: 'dd' })).toBeTruthy();
  failed = true;
  await tick(180_000);
  expect(screen.queryByText(commit, { selector: 'dd' })).toBeNull();
  expect(screen.queryByText(/reload the page/i)).toBeNull();
  expect(screen.getByText('The saved source has not been read for 3 minutes.')).toBeTruthy();
});
