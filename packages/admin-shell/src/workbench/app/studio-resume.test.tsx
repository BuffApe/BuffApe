import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { openPrototypeDetails } from './test/prototype-details.ts';

const sentence = /has not answered/;
let visibility: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, '', '#/prototype');
  visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '#');
});
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));

function fixture(overrides: Partial<ReturnType<typeof loopFacts>> = {}) {
  const known = { ...loopFacts(), committedLevel: 'auto', effectiveLevel: 'auto', ...overrides };
  const answer = { studio: async (_init?: RequestInit) => Response.json(known) };
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === '/api/studio') return answer.studio(init);
    if (url === '/api/prototype/snapshot') return Response.json({ status: 'idle' });
    return Response.json({});
  });
  render(
    <LoopLocale>
      <StudioApp token="t" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
  const studioReads = () => fetch.mock.calls.filter(([url]) => url === '/api/studio').length;
  return { known, answer, studioReads };
}

const confirmed = () => screen.getByRole('button', { name: 'Development level: Autopilot' });
const unknown = () => screen.getByRole('button', { name: 'Development level: Reading…' });
function hide() {
  visibility.mockReturnValue('hidden');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
}
function wake(by: 'visibilitychange' | 'focus') {
  visibility.mockReturnValue('visible');
  act(() => (by === 'focus' ? window : document).dispatchEvent(new Event(by)));
}

it('records valid snapshot proof after returning to the same confirmed Studio facts', async () => {
  const known = {
    ...loopFacts(),
    appUrl: 'https://app.example.test',
    committedLevel: 'auto',
    effectiveLevel: 'auto',
  };
  const source = { change: 'C-001', checkout: 'example', commit: 'a'.repeat(40), dirty: false };
  const passed = { status: 'passed', source, proof: source, recordable: true };
  const studio = Promise.withResolvers<Response>();
  const old = Promise.withResolvers<Response>();
  const fresh = Promise.withResolvers<Response>();
  let reads = 0;
  let returned = false;
  const fetch = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    if (url === '/api/studio')
      return returned ? (await studio.promise).clone() : Response.json(known);
    if (url === '/api/state') return Response.json({ prototypeHome: true });
    if (url === '/api/prototype/snapshot') {
      reads++;
      return reads === 2 ? old.promise : reads === 3 ? fresh.promise : Response.json(passed);
    }
    if (url === '/api/save') return Response.json({ ok: true, files: [] });
    return Response.json({ ok: true });
  });
  render(
    <LoopLocale>
      <StudioApp token="t" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
  await tick();
  openPrototypeDetails();
  fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
  await tick();
  expect(reads).toBe(2);

  returned = true;
  hide();
  wake('focus');
  await tick();
  // The level the last read said stays on the chip while the page reads again after the return.
  expect(confirmed()).toBeTruthy();
  await act(async () => studio.resolve(Response.json(known)));
  expect(confirmed()).toBeTruthy();
  expect(reads).toBe(3);
  await act(async () => fresh.resolve(Response.json(passed)));
  expect(fetch).toHaveBeenCalledWith(
    '/api/run',
    expect.objectContaining({ body: JSON.stringify({ id: 'version:C-001' }) }),
  );
  await act(async () => old.resolve(Response.json({ status: 'idle', source })));
});

it('cancels the pre-focus read in a still-visible window and reads only once on return', async () => {
  const f = fixture();
  await tick();
  expect(confirmed()).toBeTruthy();
  const old = Promise.withResolvers<Response>();
  let preFocus: AbortSignal | null | undefined;
  f.answer.studio = (init) => {
    preFocus = init?.signal;
    return old.promise;
  };
  await tick(1000);
  const fresh = Promise.withResolvers<Response>();
  f.answer.studio = () => fresh.promise;
  act(() => window.dispatchEvent(new Event('blur')));
  wake('focus');
  // The chip keeps what the last read said until a newer read answers.
  expect(confirmed()).toBeTruthy();
  expect(preFocus?.aborted).toBe(true);
  await act(async () => old.resolve(Response.json(f.known)));
  expect(confirmed()).toBeTruthy();
  expect(f.studioReads()).toBe(3);
  await act(async () => fresh.resolve(Response.json(f.known)));
  expect(confirmed()).toBeTruthy();
  wake('visibilitychange');
  await tick(1);
  expect(f.studioReads()).toBe(3);
  expect(confirmed()).toBeTruthy();

  f.answer.studio = async () => Response.json(f.known);
  act(() => window.dispatchEvent(new Event('blur')));
  wake('focus');
  expect(confirmed()).toBeTruthy();
  await tick();
  expect(f.studioReads()).toBe(4);
  expect(confirmed()).toBeTruthy();
});

it('withdraws all Running badges after a six-minute suspension until fresh health arrives', async () => {
  window.history.replaceState(null, '', '#/dev');
  const f = fixture({
    stack: {
      state: 'running',
      app: '',
      admin: '',
      api: '',
      docker: 'up',
      answers: { app: true, admin: true, api: true },
    },
  });
  await tick();
  expect(screen.getAllByText('Running')).toHaveLength(4);

  const fresh = Promise.withResolvers<Response>();
  f.answer.studio = () => fresh.promise;
  hide();
  // The clock moves while browser tasks are suspended. No timer runs until return.
  const suspendedAt = performance.now();
  vi.spyOn(performance, 'now').mockImplementation(() => suspendedAt + 6 * 60_000);
  wake('visibilitychange');
  await tick();
  expect(f.studioReads()).toBe(2);
  expect(screen.queryAllByText('Running')).toHaveLength(0);
  const badges = screen.getAllByText('Unknown');
  expect(badges).toHaveLength(5);
  for (const badge of badges) expect(badge.style.border).toContain('dashed');
  await act(async () => fresh.resolve(Response.json(f.known)));
  expect(screen.getAllByText('Running')).toHaveLength(4);
});

it.each(['running', 'stopping'] as const)(
  'disables Start and Stop while the previously %s stack awaits a fresh answer',
  async (state) => {
    window.history.replaceState(null, '', '#/dev');
    const f = fixture({ stack: { state, app: '', admin: '', api: '' } });
    const button = (name: string) => screen.getByRole('button', { name });
    await tick();
    expect(button('Start')).toHaveProperty('disabled', true);
    expect(button('Stop')).toHaveProperty('disabled', state === 'stopping');

    const fresh = Promise.withResolvers<Response>();
    f.answer.studio = () => fresh.promise;
    hide();
    wake('visibilitychange');
    await tick();
    expect(f.studioReads()).toBe(2);
    expect(screen.getAllByText('Unknown')).toHaveLength(5);
    expect(button('Start')).toHaveProperty('disabled', true);
    expect(button('Stop')).toHaveProperty('disabled', true);

    await act(async () => fresh.resolve(Response.json(f.known)));
    expect(button('Stop')).toHaveProperty('disabled', state === 'stopping');
  },
);

it.each(['visibilitychange', 'focus'] as const)(
  'confirms Autopilot on %s after a six-minute wait, incomplete facts and another return',
  async (by) => {
    const f = fixture();
    await tick();
    expect(confirmed()).toBeTruthy();
    hide();
    await tick(6 * 60_000);
    expect(f.studioReads()).toBe(1);
    f.answer.studio = async () =>
      Response.json({ ...f.known, committedLevel: undefined, effectiveLevel: undefined });
    wake(by);
    await tick();
    expect(f.studioReads()).toBe(2);
    expect(unknown()).toBeTruthy();

    let signal: AbortSignal | null | undefined;
    f.answer.studio = (init) => {
      signal = init?.signal;
      return new Promise<Response>(() => {});
    };
    await tick(11_000);
    expect(signal?.aborted).toBe(true);
    expect(f.studioReads()).toBe(3);
    expect(unknown()).toBeTruthy();
    f.answer.studio = async () => Response.json(f.known);
    await tick(60_000);
    expect(f.studioReads()).toBe(3);
    hide();
    wake(by);
    await tick();
    expect(f.studioReads()).toBe(4);
    expect(confirmed()).toBeTruthy();
  },
);

it.each(['visibilitychange', 'focus'] as const)(
  'discards the read suspended before hide and coalesces wake events beginning with %s',
  async (by) => {
    const f = fixture();
    await tick();
    expect(confirmed()).toBeTruthy();
    const stale = Promise.withResolvers<Response>();
    let suspended: AbortSignal | null | undefined;
    f.answer.studio = (init) => {
      suspended = init?.signal;
      return stale.promise;
    };
    await tick(1000);
    hide();
    expect(suspended?.aborted).toBe(false);
    const fresh = Promise.withResolvers<Response>();
    f.answer.studio = () => fresh.promise;
    wake(by);
    expect(suspended?.aborted).toBe(true);
    wake(by === 'focus' ? 'visibilitychange' : 'focus');
    await tick();
    expect(f.studioReads()).toBe(3);
    expect(confirmed()).toBeTruthy();
    wake(by);
    await act(async () => fresh.resolve(Response.json({ ...f.known, committedLevel: undefined })));
    await tick(1);
    expect(f.studioReads()).toBe(3);
    await act(async () => stale.resolve(Response.json(f.known)));
    expect(unknown()).toBeTruthy();
    expect(f.studioReads()).toBe(3);
  },
);

// A hidden page's timers and reads are throttled or frozen: 144 minutes pass with no poll.
async function hiddenFor144Minutes(f: ReturnType<typeof fixture>) {
  await tick();
  expect(f.studioReads()).toBe(1);
  hide();
  await tick(144 * 60_000);
  expect(f.studioReads()).toBe(1);
}

it('never counts hidden time: a poll fires at once on visible and the sentence does not show', async () => {
  const f = fixture();
  await hiddenFor144Minutes(f);
  expect(screen.getByText('The studio has not answered for 144 minutes.')).toBeTruthy();
  const slow = Promise.withResolvers<Response>();
  f.answer.studio = () => slow.promise;
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(f.studioReads()).toBe(2);
  expect(screen.queryByText(sentence)).toBeNull();
  await act(async () => slow.resolve(Response.json(f.known)));
  expect(screen.queryByText(sentence)).toBeNull();
  // The age now reads from the new answer, not from before the hidden time.
  f.answer.studio = () => new Promise<Response>(() => {});
  await tick(179_000);
  expect(screen.queryByText(sentence)).toBeNull();
  await tick(1000);
  expect(screen.getByText('The studio has not answered for 3 minutes.')).toBeTruthy();
});

it('does the same when the window gets focus', async () => {
  const f = fixture();
  await hiddenFor144Minutes(f);
  // The read after focus is still in flight: the age must already count from the return.
  f.answer.studio = () => new Promise<Response>(() => {});
  visibility.mockReturnValue('visible');
  act(() => window.dispatchEvent(new Event('focus')));
  await tick();
  expect(f.studioReads()).toBe(2);
  expect(screen.queryByText(sentence)).toBeNull();
});

it('still says so when the poll after coming back really fails', async () => {
  const f = fixture();
  await hiddenFor144Minutes(f);
  f.answer.studio = async () => Response.json({}, { status: 503 });
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(f.studioReads()).toBe(2);
  expect(screen.queryByText(sentence)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Development level: Autopilot' })).toBeNull();
  await tick(180_000);
  expect(screen.getByText('The studio has not answered for 3 minutes.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Development level:/ })).toBeNull();
  // Focusing the window does not hide an outage that is still going on.
  act(() => window.dispatchEvent(new Event('focus')));
  await tick();
  expect(screen.getByText(sentence)).toBeTruthy();
});
