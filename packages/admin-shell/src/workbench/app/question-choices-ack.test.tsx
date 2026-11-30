import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import drawnEn from '../../../../../apps/playground/prototype/0811/fu32d/words.en.ts';
import drawnEs from '../../../../../apps/playground/prototype/0811/fu32d/words.es.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { useQuestionChoices } from './question-choices.ts';
import { StudioApp } from './StudioApp.tsx';

const base: Chat = {
  id: 'brief-created',
  page: 'brief',
  title: 'brief',
  work: 'planning',
  agent: 'claude',
  state: 'idle',
  messages: [],
};
const at = '2026-11-12T12:00:00Z';

describe.each(['en', 'es'] as const)('%s successful choice awaiting its transcript', (locale) => {
  const words = locale === 'en' ? drawnEn : drawnEs;
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = translator.forLocale(locale);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={translator}>{children}</I18nProvider>
  );
  const question = words['fu32.pilot'];
  const request = t('studio.questions.request', {
    question: t('studio.questions.numbered', {
      number: new Intl.NumberFormat(locale).format(1),
      question,
    }),
  });
  const stored: Chat = {
    ...base,
    state: 'running',
    messages: [{ from: 'you', text: request, at }],
  };

  it('blocks a second POST after new-chat send success until polling returns the request', async () => {
    const saved: StudioState = {
      product: { name: 'Notes', branch: 'main' },
      agents: { file: { default: 'claude', level: 'guide', work: {} }, found: [] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
      seeds: [],
      chats: [],
      plan: {
        brief: {
          sections: {
            'The idea': 'Notes',
            'Open questions': `${question}\n${words['fu32.invite']}`,
          },
        },
        milestones: [],
        changes: [],
        journeys: [],
        brand: null,
      },
    };
    let chat = base;
    let accepted = false;
    let pollsAfterSuccess = 0;
    const sends: unknown[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/send')) {
        sends.push(JSON.parse(String(init?.body)));
        accepted = true;
        return Response.json({ ok: true }, { status: 202 });
      }
      if (url === `/api/chats/${base.id}`) {
        if (accepted) pollsAfterSuccess++;
        return Response.json(chat);
      }
      return Response.json(url === '/api/chats' ? base : saved);
    });
    render(
      <StudioApp
        token="local"
        fetch={fetch as typeof globalThis.fetch}
        every={20}
        dark={false}
        onDark={() => {}}
      />,
      { wrapper },
    );
    const first = (
      await screen.findAllByRole('button', { name: t('studio.loop.choice.forMe') })
    ).at(0);
    if (!first) throw new Error('Missing choice');
    fireEvent.click(first);
    await waitFor(() => expect(pollsAfterSuccess).toBeGreaterThanOrEqual(2));
    const buttons = screen.getAllByRole('button', { name: t('studio.loop.choice.forMe') });
    for (const button of buttons) fireEvent.click(button);
    expect(sends).toEqual([{ text: request }]);
    for (const button of buttons) expect(button).toHaveProperty('disabled', true);
    chat = stored;
    await screen.findByText(t('studio.questions.pending'));
    expect(sends).toHaveLength(1);
    chat = {
      ...stored,
      state: 'idle',
      messages: [
        ...stored.messages,
        { from: 'agent', agent: 'codex', text: 'A small pilot.', at },
        { from: 'system', text: '', end: { seconds: 1 }, at },
      ],
    };
    await screen.findByRole('button', { name: t('studio.questions.change') });
    const card = screen.getByRole('heading', { name: question }).closest('li');
    if (!card) throw new Error('Missing question card');
    expect(within(card).getByText('A small pilot.')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: t('studio.loop.choice.forMe') })).toBeNull();
    expect(sends).toHaveLength(1);
  });

  it('keeps the guard across chat creation, then releases it on a different existing chat', async () => {
    const send = vi.fn(async () => true);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: { ...base, id: '' } },
    });
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(true);
    h.rerender({ chat: base });
    expect(h.result.current.sending).toBe(true);
    h.rerender({ chat: { ...base, id: 'another-existing' } });
    expect(h.result.current.sending).toBe(false);
    await act(() => h.result.current.choose(question, 1));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('releases on a newly finished turn, while an old finished turn cannot release the guard', async () => {
    const old: Chat = {
      ...base,
      messages: [{ from: 'system', text: '', end: { seconds: 1 }, at }],
    };
    const h = renderHook(({ chat }) => useQuestionChoices(chat, async () => true), {
      wrapper,
      initialProps: { chat: old },
    });
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(true);
    h.rerender({ chat: { ...old, messages: [...old.messages] } });
    expect(h.result.current.sending).toBe(true);
    h.rerender({
      chat: {
        ...old,
        messages: [
          ...old.messages,
          { from: 'system', text: '', end: { seconds: 2 }, at: '2026-11-12T12:00:02Z' },
        ],
      },
    });
    expect(h.result.current.sending).toBe(false);
  });

  it('waits for the new matching request when retrying a failed turn', async () => {
    const failed: Chat = {
      ...base,
      state: 'failed',
      messages: [
        ...stored.messages,
        { from: 'system', text: '', end: { seconds: 1, failed: true }, at },
      ],
    };
    const send = vi.fn(async () => true);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: failed },
    });
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(true);
    await act(() => h.result.current.choose(question, 1));
    expect(send).toHaveBeenCalledOnce();
    h.rerender({
      chat: {
        ...failed,
        state: 'running',
        messages: [...failed.messages, { from: 'you', text: request, at: '2026-11-12T12:00:03Z' }],
      },
    });
    expect(h.result.current.sending).toBe(false);
    expect(h.result.current.choices[`1:${question}`]?.status).toBe('pending');
  });

  it('retries false and thrown sends immediately but holds a successful retry for its request', async () => {
    const send = vi
      .fn<(text: string) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue(true);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: base },
    });
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(false);
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(false);
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(true);
    expect(send).toHaveBeenCalledTimes(3);
    h.rerender({ chat: stored });
    expect(h.result.current.sending).toBe(false);
  });

  it('releases the guard on unmount so an old captured callback cannot send after cleanup', async () => {
    const send = vi.fn(async () => true);
    const h = renderHook(() => useQuestionChoices(base, send), { wrapper });
    await act(() => h.result.current.choose(question, 1));
    expect(h.result.current.sending).toBe(true);
    const captured = h.result.current.choose;
    h.unmount();
    await captured(question, 1);
    expect(send).toHaveBeenCalledOnce();
  });
});
