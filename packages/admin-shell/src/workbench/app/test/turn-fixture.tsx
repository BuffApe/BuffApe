import type { Chat } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { StudioApp } from '../StudioApp.tsx';
import { LoopLocale, loopFacts } from './loop-fixture.tsx';

export const at = '2026-11-06T12:00:00.000Z';
const every = 60_000;

/** The test owns the clock: no poll can land between a query and its action. */
export async function fixture(status: Chat['state'] = 'running') {
  const current: Chat = {
    id: 'brief',
    title: 'brief',
    page: 'brief',
    work: 'planning',
    agent: 'claude',
    state: status,
    messages: [{ from: 'you', text: 'Make the brief', at }],
  };
  const state = loopFacts();
  state.chats = [current];
  let stop = async (_body: unknown, _init?: RequestInit) =>
    Response.json({ ok: true, confirmation: 'Process identity is unknown.' });
  let send = async (body: { text: string }) => {
    current.messages.push({ from: 'you', text: body.text, at: new Date().toISOString() });
    current.state = 'running';
    return Response.json({ ok: true });
  };
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('/stop')) return stop(JSON.parse(String(init?.body)), init);
    if (path.endsWith('/send')) return send(JSON.parse(String(init?.body)));
    return Response.json(path === '/api/studio' ? state : current);
  });
  const mount = async () => {
    let ui!: ReturnType<typeof render>;
    await act(async () => {
      ui = render(
        <LoopLocale>
          <StudioApp
            token="test"
            fetch={fetch as typeof globalThis.fetch}
            every={every}
            dark={false}
            onDark={() => {}}
          />
        </LoopLocale>,
      );
    });
    // The composer can appear before the first chat read supplies the turn's identity.
    expect(screen.getByText('Make the brief', { selector: 'p' })).toBeTruthy();
    return ui;
  };
  window.history.replaceState(null, '', '#/brief');
  const ui = await mount();
  return {
    current,
    state,
    fetch,
    ui,
    mount,
    stop: (next: typeof stop) => {
      stop = next;
    },
    send: (next: typeof send) => {
      send = next;
    },
  };
}

export function bodies(f: Awaited<ReturnType<typeof fixture>>, route: string) {
  return f.fetch.mock.calls
    .filter(([path]) => path.endsWith(route))
    .map(([, init]) => JSON.parse(String(init?.body)));
}

/** Finish the poll and its resulting effects before changing the fixture again. */
export async function poll(times = 1) {
  await act(async () => vi.advanceTimersByTimeAsync(every * times));
}

export async function click(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
}

export function queue(text: string) {
  const box = screen.getByRole('textbox', { name: 'About: Brief' });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(screen.getByText('Sends when this turn ends')).toBeTruthy();
  expect(box).toHaveProperty('disabled', true);
  return box;
}
