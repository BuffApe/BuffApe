import type { Chat } from '@buffcore/contracts/workbench';
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SnapshotRequest } from './prototype-snapshot.ts';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';
import { useStudio } from './useStudio.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const tick = async (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const source = { change: 'C-001', checkout: 'test', commit: 'a'.repeat(40), dirty: false };

it('serializes the actual studio, chat and snapshot pollers while their fetches answer slowly', async () => {
  const state = loopFacts();
  const chat: Chat = {
    id: 'prototype',
    title: 'prototype',
    page: 'prototype',
    work: 'design',
    agent: 'claude',
    state: 'running',
    messages: [],
  };
  state.chats = [chat];
  const active = new Map<string, number>();
  const peak = new Map<string, number>();
  const fetch = vi.fn((path: string, init?: RequestInit) => {
    active.set(path, (active.get(path) ?? 0) + 1);
    peak.set(path, Math.max(peak.get(path) ?? 0, active.get(path) ?? 0));
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal;
      const abort = () => {
        clearTimeout(timer);
        active.set(path, (active.get(path) ?? 0) - 1);
        reject(new Error('Aborted'));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', abort);
        active.set(path, (active.get(path) ?? 0) - 1);
        resolve(
          Response.json(
            path === '/api/studio'
              ? state
              : path === '/api/prototype/snapshot'
                ? { status: 'running', source }
                : path === '/api/prototype/scenes'
                  ? { ok: false, reason: 'none' }
                  : chat,
          ),
        );
      }, 3000);
      signal?.addEventListener('abort', abort, { once: true });
    });
  });
  window.history.replaceState(null, '', '#/prototype');
  const view = render(
    <LoopLocale>
      <StudioApp
        token="test"
        dark={false}
        onDark={() => {}}
        fetch={fetch as typeof globalThis.fetch}
      />
    </LoopLocale>,
  );
  for (let second = 0; second < 25; second++) await tick(1000);
  for (const path of ['/api/studio', '/api/chats/prototype', '/api/prototype/snapshot']) {
    expect(fetch.mock.calls.filter(([url]) => url === path).length).toBeGreaterThan(2);
    expect(peak.get(path)).toBe(1);
  }
  view.unmount();
  expect([...active.values()].every((count) => count === 0)).toBe(true);
  await tick(60_000);
  expect(vi.getTimerCount()).toBe(0);
});

it('reads studio run status every second while a run is active, otherwise every five seconds', async () => {
  const state = loopFacts();
  state.chats = [];
  state.runs = {};
  const fetch = vi.fn(async () => Response.json(state));
  const hook = renderHook(() => useStudio({ token: 'test', dark: false, onDark() {}, fetch }), {
    wrapper: LoopLocale,
  });
  await tick();
  await tick(4999);
  expect(fetch).toHaveBeenCalledTimes(1);
  state.runs.check = { state: 'running' };
  await tick(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  await tick(1000);
  expect(fetch).toHaveBeenCalledTimes(3);
  hook.unmount();
});

it('backs off snapshot failures and resets after a successful status', async () => {
  let ok = false;
  const signals: AbortSignal[] = [];
  const snapshot = vi.fn(async (_body: SnapshotRequest, signal?: AbortSignal) => {
    if (signal) signals.push(signal);
    if (!ok) return undefined;
    return { status: 'running' as const, source };
  });
  const hook = renderHook(() => usePrototypeSnapshot({ snapshot }, 0, 'C-001'));
  await tick();
  await tick(9999);
  expect(snapshot).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(snapshot).toHaveBeenCalledTimes(2);
  ok = true;
  await tick(19_999);
  expect(snapshot).toHaveBeenCalledTimes(2);
  await tick(1);
  expect(snapshot).toHaveBeenCalledTimes(3);
  await tick(1000);
  expect(snapshot).toHaveBeenCalledTimes(4);
  expect(hook.result.current.reply?.status).toBe('running');
  hook.unmount();
  expect(signals.every((signal) => signal.aborted)).toBe(true);
});
