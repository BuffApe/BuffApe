import type { Chat } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { StudioApp } from './StudioApp.tsx';
import { at, LoopLocale, loopFacts } from './test/loop-fixture.tsx';

afterEach(cleanup);
const t = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' }).forLocale('en');
const question = 'Which feels closer to your app?';
const brief = (): Chat => ({
  id: 'brief',
  title: 'brief',
  page: 'brief',
  work: 'planning',
  agent: 'claude',
  state: 'idle',
  messages: [{ from: 'agent', text: question, at }],
  waiting: { question, questions: [{ question, recommend: 'Warm' }], at, turn: 'turn-1' },
});

/** The studio with the Brief's chat: its read and its sends wait for the test to let them go. */
function studio(hash: string) {
  const state = loopFacts();
  const chat = brief();
  state.chats = [chat];
  let read: () => void = () => {};
  let sent: () => void = () => {};
  const reading = new Promise<void>((resolve) => (read = resolve));
  const sending = new Promise<void>((resolve) => (sent = resolve));
  const fetch = vi.fn(async (path: string) => {
    if (path === '/api/studio') return Response.json(state);
    if (path === '/api/chats/brief/send') {
      await sending;
      return Response.json({ ok: true });
    }
    if (path === '/api/chats/brief') {
      await reading;
      return Response.json(chat);
    }
    return new Response(null, { status: 404 });
  });
  window.history.replaceState(null, '', hash);
  render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        // Slower than a redraw on a busy two-core CI runner, so act() can settle between polls.
        every={250}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  return { fetch, read: () => act(async () => read()), sent: () => act(async () => sent()) };
}

it('waits for the step’s chat: the card never shows the step, then the question it missed', async () => {
  const { read } = studio('#/brief');
  expect(await screen.findByRole('heading', { name: t('studio.one.doc.brief') })).toBeTruthy();
  expect(screen.queryByText(t('studio.one.read.brief'))).toBeNull();
  await read();
  const card = await screen.findByRole(
    'region',
    { name: t('studio.one.turn') },
    { timeout: 5_000 },
  );
  expect(within(card).getByRole('heading', { name: question })).toBeTruthy();
});

it('an answer that lands after the person moved on leaves them on the page they chose', async () => {
  const { fetch, read, sent } = studio('#/brief');
  await read();
  const card = await screen.findByRole(
    'region',
    { name: t('studio.one.turn') },
    { timeout: 5_000 },
  );
  fireEvent.click(within(card).getByRole('button', { name: 'Warm' }));
  fireEvent.click(
    within(card).getByRole('button', { name: t('studio.one.decide.send', { count: 1 }) }),
  );
  await waitFor(() =>
    expect(fetch.mock.calls.some(([path]) => path === '/api/chats/brief/send')).toBe(true),
  );
  await act(async () => {
    window.location.hash = '#/plan';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await sent();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(window.location.hash).toBe('#/plan');
});
