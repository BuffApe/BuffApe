import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, '', '#');
});
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const source = { change: 'C-001', checkout: 'fixture/notes', commit: 'b'.repeat(40), dirty: false };
const unread = /The saved source could not be read|Reload the page/;
const slow = (ms: number, body: () => Response) =>
  new Promise<Response>((done) => setTimeout(() => done(body()), ms));

function mountPrototype(
  snapshot: () => Promise<Response>,
  studio = () => Promise.resolve(Response.json(loopFacts())),
) {
  window.history.replaceState(null, '', '#/prototype');
  const fetch = vi.fn(async (path: RequestInfo | URL) => {
    if (path === '/api/studio') return studio();
    if (path === '/api/prototype/snapshot') return snapshot();
    if (path === '/api/state') return Response.json({ prototypeHome: false });
    return Response.json({}, { status: 404 });
  });
  render(
    <LoopLocale>
      <StudioApp token="fixture" fetch={fetch} every={undefined} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
}

it.each([2000, 8000])(
  'shows Loading, never Checking or a failure, while a healthy first read takes %i ms',
  async (ms) => {
    mountPrototype(() => slow(ms, () => Response.json({ status: 'idle', source })));
    for (let at = 0; at < ms - 100; at += 500) {
      await tick(at === 0 ? 100 : 500);
      expect(screen.queryByText(unread), `failure at ${at}`).toBeNull();
      expect(screen.queryByText(/Checking/), `checking at ${at}`).toBeNull();
      expect(screen.getByText('Loading…')).toBeTruthy();
    }
    await tick(ms);
    expect(screen.queryByText(unread)).toBeNull();
    expect(screen.queryByText(/Checking/)).toBeNull();
    expect(screen.getByText(source.commit, { selector: 'dd' })).toBeTruthy();
  },
);

it.each([15_000, 60_000])(
  'keeps waiting, saying Checking, while a healthy first read takes %i ms (Git on a busy machine)',
  async (ms) => {
    mountPrototype(() => slow(ms, () => Response.json({ status: 'idle', source })));
    await tick(100);
    await tick(ms - 1100);
    expect(screen.queryByText(unread)).toBeNull();
    expect(screen.getByText('Checking saved source…')).toBeTruthy();
    await tick(1500);
    expect(screen.queryByText(unread)).toBeNull();
    expect(screen.queryByText(/Checking/)).toBeNull();
    expect(screen.getByText(source.commit, { selector: 'dd' })).toBeTruthy();
  },
);

it('says the saved source has not been read after three minutes of no answer', async () => {
  mountPrototype(() => new Promise<Response>(() => {}));
  await tick(100);
  await tick(178_900);
  expect(screen.queryByText(unread)).toBeNull();
  await tick(2000);
  expect(screen.queryByText(/has not been read for 3 minutes/)).toBeTruthy();
});
