import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '', '#');
});
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const commit = 'b'.repeat(40);
const chip = (level = 'Autopilot') =>
  screen.queryByRole('button', { name: `Development level: ${level}` });
const known = (level: 'auto' | 'guide' = 'auto') => {
  const facts = { ...loopFacts(), committedLevel: level, effectiveLevel: level };
  if (facts.agents.file) facts.agents.file.level = level;
  return facts;
};

/** A studio whose reads change from the moment the save is posted (as a server holding a level). */
function mount(read: () => Promise<Response>) {
  let posted = false;
  let reply: (response: Response) => void = () => {};
  const result = new Promise<Response>((resolve) => {
    reply = resolve;
  });
  window.history.replaceState(null, '', '#/brief');
  const fetch = vi.fn(async (path: RequestInfo | URL) => {
    if (path === '/api/level') {
      posted = true;
      return result;
    }
    if (path === '/api/studio') return posted ? read() : Response.json(known());
    return Response.json({}, { status: 404 });
  });
  render(
    <LoopLocale>
      <StudioApp token="level" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
  const save = async () => {
    await tick();
    fireEvent.click(chip() as HTMLElement);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'You drive' }));
  };
  return { save, reply };
}

it('no longer shows the old level as in effect once a save started, while its answer is pending', async () => {
  const { save } = mount(async () => Response.json({}, { status: 503 }));
  await save();
  expect(chip()).toBeNull();
  await tick(31_000);
  expect(chip()).toBeNull();
});

it('does not bring the old level back after the save answered and the refresh failed', async () => {
  const { save, reply } = mount(async () => Response.json({}, { status: 503 }));
  await save();
  await tick(31_000);
  await act(async () => reply(Response.json({ ok: true, commit }, { status: 202 })));
  await tick();
  expect(chip()).toBeNull();
  expect(chip('You drive')).toBeNull();
});

it('shows the level the next fresh read reports', async () => {
  const { save, reply } = mount(async () => Response.json(known('guide')));
  await save();
  await act(async () => reply(Response.json({ ok: true, commit }, { status: 202 })));
  await tick(1000);
  expect(chip()).toBeNull();
  expect(chip('You drive')).toBeTruthy();
});

it('does not let a read that began before the save bring the old level back', async () => {
  let release: (response: Response) => void = () => {};
  let reads = 0;
  window.history.replaceState(null, '', '#/brief');
  const fetch = vi.fn(async (path: RequestInfo | URL) => {
    if (path === '/api/level') return new Promise<Response>(() => {});
    if (path === '/api/studio') {
      reads++;
      if (reads === 3) return new Promise<Response>((done) => (release = done));
      return Response.json(known());
    }
    return Response.json({}, { status: 404 });
  });
  render(
    <LoopLocale>
      <StudioApp token="level" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
  await tick(2000);
  expect(reads).toBe(3);
  fireEvent.click(chip() as HTMLElement);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'You drive' }));
  await act(async () => release(Response.json(known())));
  expect(chip()).toBeNull();
});

it('does not keep the old level a poll answered while the save was pending, after the save answered and later reads fail', async () => {
  let phase: 'before' | 'posting' | 'after' = 'before';
  let reply: (response: Response) => void = () => {};
  const result = new Promise<Response>((resolve) => {
    reply = resolve;
  });
  window.history.replaceState(null, '', '#/brief');
  const fetch = vi.fn(async (path: RequestInfo | URL) => {
    if (path === '/api/level') {
      phase = 'posting';
      return result;
    }
    // Until the server applies the save it truthfully still says auto; after the answer reads fail.
    if (path === '/api/studio')
      return phase === 'after' ? Response.json({}, { status: 503 }) : Response.json(known());
    return Response.json({}, { status: 404 });
  });
  render(
    <LoopLocale>
      <StudioApp token="level" fetch={fetch} every={1000} dark={false} onDark={vi.fn()} />
    </LoopLocale>,
  );
  await tick();
  fireEvent.click(chip() as HTMLElement);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'You drive' }));
  await tick(1500);
  phase = 'after';
  await act(async () => reply(Response.json({ ok: true, commit }, { status: 202 })));
  await tick(31_000);
  expect(chip()).toBeNull();
  expect(chip('You drive')).toBeNull();
});
