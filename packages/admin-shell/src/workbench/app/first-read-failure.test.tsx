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
const offline = /the studio isn't answering/i;

function mount(page: string, respond: (init?: RequestInit) => Promise<Response>) {
  window.history.replaceState(null, '', `#/${page}`);
  const fetch = vi.fn(async (_path: RequestInfo | URL, init?: RequestInit) => respond(init));
  return render(
    <LoopLocale>
      <StudioApp token="fixture" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
}

it.each(['brief', 'setup', 'brand', 'prototype', 'work', 'plan', 'agents'])(
  'says the studio is not answering at once when the first read of %s is a server error',
  async (page) => {
    mount(page, async () => Response.json({}, { status: 503 }));
    await tick();
    expect(screen.getByText(offline)).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  },
);

it('says so at once when the first fetch is rejected, and recovers when the studio answers', async () => {
  let up = false;
  mount('brief', async () => {
    if (!up) throw new TypeError('Failed to fetch');
    return Response.json(loopFacts());
  });
  await tick();
  expect(screen.getByText(offline)).toBeTruthy();
  up = true;
  await tick(5000);
  expect(screen.queryByText(offline)).toBeNull();
  expect(screen.getByText('Write notes')).toBeTruthy();
});

it('loads while the first read is in flight and says offline once it times out', async () => {
  mount(
    'brief',
    ({ signal } = {}) =>
      new Promise<Response>((_, reject) =>
        signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
      ),
  );
  await tick(9999);
  expect(screen.getByText('Loading…')).toBeTruthy();
  expect(screen.queryByText(offline)).toBeNull();
  await tick(1);
  expect(screen.getByText(offline)).toBeTruthy();
});

it('does not wait on a studio that keeps answering without a plan beyond three minutes', async () => {
  const facts = { ...loopFacts(), plan: undefined };
  mount('brief', async () => Response.json(facts));
  await tick();
  expect(screen.getByText('Loading…')).toBeTruthy();
  await tick(10_000);
  expect(screen.getByText('Checking…')).toBeTruthy();
  await tick(171_000);
  expect(screen.queryByText(/loading|checking/i)).toBeNull();
  expect(
    screen.getByText('The studio is answering but has not read the plan for 3 minutes.'),
  ).toBeTruthy();
});

it('shows the plan pages as soon as the plan arrives after a wait', async () => {
  const facts = loopFacts();
  let withPlan = false;
  mount('plan', async () => Response.json(withPlan ? facts : { ...facts, plan: undefined }));
  await tick();
  await tick(20_000);
  expect(screen.getByText('Checking…')).toBeTruthy();
  withPlan = true;
  await tick(30_000);
  expect(screen.queryByText('Checking…')).toBeNull();
  expect(screen.queryByText(/has not read the plan/)).toBeNull();
});

const source = { change: 'C-001', checkout: 'fixture/notes', commit: 'b'.repeat(40), dirty: false };
const unread = /The saved source could not be read/;

function mountPrototype(snapshot: () => Promise<Response>) {
  window.history.replaceState(null, '', '#/prototype');
  const fetch = vi.fn(async (path: RequestInfo | URL) => {
    if (path === '/api/studio') return Response.json(loopFacts());
    if (path === '/api/prototype/snapshot') return snapshot();
    if (path === '/api/state') return Response.json({ prototypeHome: false });
    return Response.json({}, { status: 404 });
  });
  render(
    <LoopLocale>
      <StudioApp token="fixture" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
}

it('says the saved source could not be read at once when only its first read fails, never Checking', async () => {
  let up = false;
  mountPrototype(async () =>
    up ? Response.json({ status: 'idle', source }) : Response.json({}, { status: 503 }),
  );
  await tick(1000);
  expect(screen.getByText(unread)).toBeTruthy();
  expect(screen.queryByText('Loading…')).toBeNull();
  await tick(11_000);
  expect(screen.getByText(unread)).toBeTruthy();
  expect(screen.queryByText('Checking saved source…')).toBeNull();
  up = true;
  await tick(31_000);
  expect(screen.queryByText(unread)).toBeNull();
  expect(screen.getByText(source.commit, { selector: 'dd' })).toBeTruthy();
});

it('loads while the first saved-source read is in flight', async () => {
  mountPrototype(() => new Promise<Response>(() => {}));
  await tick(1000);
  expect(screen.getByText('Loading…')).toBeTruthy();
  expect(screen.queryByText(unread)).toBeNull();
});
