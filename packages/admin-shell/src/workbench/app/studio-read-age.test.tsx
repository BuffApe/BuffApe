import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, '', '#/prototype');
});
afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, '', '#');
});
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const commit = 'b'.repeat(40);
const source = { change: 'C-001', checkout: 'fixture/notes', commit, dirty: false };
const confirmed = () => screen.getByRole('button', { name: 'Development level: Autopilot' });
const saved = () => screen.getByText(commit, { selector: 'dd' });

function fixture() {
  const known = { ...loopFacts(), committedLevel: 'auto', effectiveLevel: 'auto' };
  const answer = {
    studio: async (_init?: RequestInit) => Response.json(known),
    snapshot: async (_init?: RequestInit) => Response.json({ status: 'idle', source }),
  };
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === '/api/studio') return answer.studio(init);
    if (url === '/api/prototype/snapshot') return answer.snapshot(init);
    if (url === '/api/state') return Response.json({ prototypeHome: false });
    return Response.json({});
  });
  const renderStudio = (token: string) => (
    <LoopLocale>
      <StudioApp token={token} fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>
  );
  const view = render(renderStudio('first'));
  return { known, answer, view, renderStudio };
}

it('keeps the last level and Prototype source through three timeouts, then expires them', async () => {
  const { answer, known, view } = fixture();
  await tick();
  expect(confirmed()).toBeTruthy();
  expect(saved()).toBeTruthy();
  const studioTimeouts = vi.fn();
  const snapshotTimeouts = vi.fn();
  const hang =
    (timedOut: () => void) =>
    ({ signal }: RequestInit = {}) =>
      new Promise<Response>((_, reject) =>
        signal?.addEventListener(
          'abort',
          () => {
            timedOut();
            reject(new Error('aborted'));
          },
          { once: true },
        ),
      );
  answer.studio = hang(studioTimeouts);
  answer.snapshot = hang(snapshotTimeouts);
  await tick(9999);
  expect(screen.queryByText('Checking…')).toBeNull();
  await tick(1);
  expect(screen.getByText('Checking…')).toBeTruthy();
  expect(screen.getByText('Checking saved source…')).toBeTruthy();
  await tick(28_000);
  expect(studioTimeouts).toHaveBeenCalledTimes(3);
  expect(snapshotTimeouts).toHaveBeenCalledTimes(3);
  expect(confirmed()).toBeTruthy();
  expect(saved()).toBeTruthy();
  expect(screen.queryByText(/Not confirmed|Reload the page|has not answered/)).toBeNull();
  await tick(141_999);
  expect(saved()).toBeTruthy();
  expect(screen.queryByText(/has not answered/)).toBeNull();
  await tick(1);
  expect(screen.getByText('The studio has not answered for 3 minutes.')).toBeTruthy();
  expect(screen.queryByText(commit, { selector: 'dd' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Development level:/ })).toBeNull();
  await tick(60_000);
  expect(screen.getByText('The studio has not answered for 4 minutes.')).toBeTruthy();
  answer.studio = async () => Response.json(known);
  answer.snapshot = async () => Response.json({ status: 'idle', source });
  await tick(45_000);
  expect(confirmed()).toBeTruthy();
  expect(saved()).toBeTruthy();
  expect(screen.queryByText(/has not answered|Checking…/)).toBeNull();
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('replaces retained facts as soon as a real unknown answer arrives', async () => {
  const { answer, known } = fixture();
  await tick();
  expect(confirmed()).toBeTruthy();
  expect(saved()).toBeTruthy();
  answer.studio = async () => Response.json({}, { status: 503 });
  answer.snapshot = async () =>
    Response.json({ error: 'temporary server failure' }, { status: 503 });
  await tick(1000);
  expect(confirmed()).toBeTruthy();
  expect(saved()).toBeTruthy();
  answer.studio = async () =>
    Response.json({
      ...known,
      effectiveLevel: undefined,
      committedLevel: undefined,
      agents: undefined,
    });
  answer.snapshot = async () =>
    Response.json({
      status: 'unavailable',
      change: source.change,
      reason: 'ui.snapshot.readFailed',
    });
  await tick(2000);
  expect(screen.getByRole('button', { name: 'Development level: Not confirmed' })).toBeTruthy();
  expect(screen.getByText('Git could not read the saved source. Reload the page.')).toBeTruthy();
  expect(screen.queryByText(commit, { selector: 'dd' })).toBeNull();
});

it('waits for the new token even if the old read answers after the change', async () => {
  const { answer, known, view, renderStudio } = fixture();
  await tick();
  expect(confirmed()).toBeTruthy();
  let resolve: (reply: Response) => void = () => {};
  const old = new Promise<Response>((done) => {
    resolve = done;
  });
  answer.studio = () => old;
  await tick(1000);
  answer.studio = () => new Promise<Response>(() => {});
  view.rerender(renderStudio('second'));
  await act(async () => resolve(Response.json(known)));
  expect(screen.getByText('Loading…')).toBeTruthy();
  expect(screen.queryByText(commit, { selector: 'dd' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Development level:/ })).toBeNull();
});

it('withdraws the previous session immediately when the server requires sign-in', async () => {
  const { answer } = fixture();
  await tick();
  expect(saved()).toBeTruthy();
  answer.studio = async () => Response.json({}, { status: 401 });
  await tick(1000);
  expect(screen.queryByText(commit, { selector: 'dd' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Development level:/ })).toBeNull();
  expect(screen.getByText(/the studio isn't answering/i)).toBeTruthy();
});
