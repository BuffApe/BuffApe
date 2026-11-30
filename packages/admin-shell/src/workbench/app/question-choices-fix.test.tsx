import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { useEcho } from './chat-session.ts';
import { useQuestionChoices } from './question-choices.ts';
import { StudioApp } from './StudioApp.tsx';

const base: Chat = {
  id: 'chat-a',
  page: 'brief',
  title: 'brief',
  work: 'planning',
  agent: 'claude',
  state: 'idle',
  messages: [],
};
const at = '2026-11-12T12:00:00Z';

describe.each(['en', 'es'])('%s FU32 fix round', (locale) => {
  const i18n = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = i18n.forLocale(locale);
  const q = locale === 'en' ? 'Which milestone first?' : '¿Con qué hito empezamos?';
  const other =
    locale === 'en' ? 'How should we invite people?' : '¿Cómo deberíamos invitar a la gente?';
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={i18n}>{children}</I18nProvider>
  );
  const request = (number: number, text = q) =>
    t('studio.questions.request', {
      question: `${locale === 'en' ? 'Question' : 'Pregunta'} ${new Intl.NumberFormat(locale, { useGrouping: false }).format(number)}: ${text}`,
    });
  const key = (number: number, text = q) => `${number}:${text}`;
  function transcript(number: number, status: 'running' | 'idle' | 'failed' = 'idle'): Chat {
    const messages: Chat['messages'] = [{ from: 'you', text: request(number), at }];
    if (status !== 'running')
      messages.push(
        { from: 'agent', agent: 'codex', text: 'A small pilot.', at },
        { from: 'system', text: '', end: { seconds: 1, failed: status === 'failed' }, at },
      );
    return { ...base, state: status, messages };
  }
  function studio(chat: Chat, prose = `${q}\n${q}\n${other}`) {
    const saved: StudioState = {
      product: { name: 'Notes', branch: 'main' },
      agents: { file: { default: 'claude', level: 'guide', work: {} }, found: [] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
      seeds: [],
      chats: [{ id: chat.id, title: 'brief', agent: chat.agent, state: chat.state }],
      plan: {
        brief: { sections: { 'The idea': 'Notes', 'Open questions': prose } },
        milestones: [],
        changes: [],
        journeys: [],
        brand: null,
      },
    };
    const fetch = vi.fn(async (url: string) =>
      Response.json(url.startsWith('/api/chats/') ? chat : saved),
    );
    return render(
      <StudioApp
        token="local"
        fetch={fetch as typeof globalThis.fetch}
        every={20}
        dark={false}
        onDark={() => {}}
      />,
      { wrapper },
    );
  }

  it('numbers identical questions and delegates only the selected occurrence', async () => {
    const send = vi.fn<(text: string) => Promise<boolean>>(async () => true);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: base },
    });
    await act(() => h.result.current.choose(q, 2));
    expect(send).toHaveBeenCalledExactlyOnceWith(request(2));
    expect(h.result.current.choices[key(2)]).toBeUndefined();
    expect(h.result.current.choices[key(1)]).toBeUndefined();
    h.rerender({ chat: transcript(2) });
    expect(h.result.current.choices[key(2)]?.status).toBe('delegated');
    await act(() => h.result.current.choose(q, 1));
    expect(send).toHaveBeenLastCalledWith(request(1));
  });

  it('derives each chat independently, including after switching back to a pending chat', async () => {
    const send = vi.fn<(text: string) => Promise<boolean>>(async () => true);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: transcript(1, 'running') },
    });
    expect(h.result.current.choices[key(1)]?.status).toBe('pending');
    await act(() => h.result.current.choose(other, 2));
    expect(send).not.toHaveBeenCalled();
    h.rerender({ chat: { ...base, id: 'chat-b' } });
    expect(h.result.current.choices[key(1)]).toBeUndefined();
    await act(() => h.result.current.choose(q, 1));
    expect(send).toHaveBeenCalledExactlyOnceWith(request(1));
    h.rerender({ chat: transcript(1, 'running') });
    expect(h.result.current.choices[key(1)]?.status).toBe('pending');
    h.rerender({ chat: transcript(1) });
    expect(h.result.current.choices[key(1)]?.answer).toBe('A small pilot.');
    h.rerender({ chat: { ...base, id: 'chat-b' } });
    expect(h.result.current.choices[key(1)]).toBeUndefined();
  });

  it('restores a completed suggestion on remount and refuses another send', async () => {
    const send = vi.fn<(text: string) => Promise<boolean>>(async () => true);
    const hook = () => renderHook(() => useQuestionChoices(transcript(2), send), { wrapper });
    const before = hook();
    before.unmount();
    const after = hook();
    expect(after.result.current.choices[key(2)]).toMatchObject({
      status: 'delegated',
      answer: 'A small pilot.',
      agent: 'codex',
    });
    await act(() => after.result.current.choose(q, 2));
    expect(send).not.toHaveBeenCalled();
    expect(after.result.current.choices[key(1)]).toBeUndefined();
  });

  it.each(['running', 'idle'] as const)(
    'retains %s transcript questions when saved prose is empty',
    async (status) => {
      studio(
        transcript(2, status),
        locale === 'en' ? 'None at the moment.' : 'Ninguna por el momento.',
      );
      expect(await screen.findByRole('heading', { name: q })).toBeTruthy();
      expect(screen.queryByText(t('studio.questions.empty'))).toBeNull();
      expect(
        screen.getByText(
          t(status === 'running' ? 'studio.questions.pending' : 'studio.questions.result'),
        ),
      ).toBeTruthy();
    },
  );

  it('keeps the selected question draft and clears it for another occurrence or question', async () => {
    studio(transcript(2));
    await screen.findByRole('button', { name: t('studio.questions.change') });
    const headings = await screen.findAllByRole('heading', { name: q });
    const answer = (index: number) => {
      const card = headings[index]?.closest('li');
      if (!card) throw new Error('Missing question');
      fireEvent.click(
        within(card).getByRole('button', {
          name: t(index === 1 ? 'studio.questions.change' : 'studio.loop.planning.answer'),
        }),
      );
    };
    answer(1);
    const composer = screen.getByRole('textbox', { name: /^(About|Sobre):/ });
    fireEvent.change(composer, { target: { value: 'Keep this correction' } });
    answer(1);
    expect(composer).toHaveProperty('value', 'Keep this correction');
    answer(0);
    expect(composer).toHaveProperty('value', '');
    fireEvent.change(composer, { target: { value: 'Another correction' } });
    const card = screen.getByRole('heading', { name: other }).closest('li');
    if (!card) throw new Error('Missing question');
    fireEvent.click(within(card).getByRole('button', { name: t('studio.loop.planning.answer') }));
    expect(composer).toHaveProperty('value', '');
    expect(document.activeElement).toBe(composer);
  });

  it('names the responding agent instead of the default and does not leak its suggestion', async () => {
    studio(transcript(2));
    expect(
      await screen.findByText(locale === 'en' ? 'Suggested by Codex' : 'Sugerencia de Codex'),
    ).toBeTruthy();
    const cards = await screen.findAllByRole('heading', { name: q });
    const first = cards[0]?.closest('li');
    const second = cards[1]?.closest('li');
    if (!first || !second) throw new Error('Missing question cards');
    expect(within(first).queryByText('A small pilot.')).toBeNull();
    expect(within(second).getByText('A small pilot.')).toBeTruthy();
  });

  it('keeps a failed transcript turn retryable and scopes it to its chat', async () => {
    const send = vi.fn<(text: string) => Promise<boolean>>(async () => false);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: transcript(1, 'failed') },
    });
    expect(h.result.current.choices[key(1)]?.status).toBe('failed');
    await act(() => h.result.current.choose(q, 1));
    expect(h.result.current.choices[key(1)]?.status).toBe('failed');
    await act(() => h.result.current.choose(q, 1));
    expect(send).toHaveBeenCalledTimes(2);
    h.rerender({ chat: { ...base, id: 'chat-b' } });
    expect(h.result.current.choices[key(1)]).toBeUndefined();
  });

  it('does not carry an in-flight echo into another chat or let its late refusal clear the new echo', async () => {
    let finish: (ok: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const post = vi.fn((text: string) => (text === 'A' ? pending : Promise.resolve(true)));
    const h = renderHook(({ chat }) => useEcho(chat, post), { initialProps: { chat: base } });
    let first: Promise<boolean> | undefined;
    act(() => {
      first = h.result.current.send('A');
    });
    h.rerender({ chat: { ...base, id: 'chat-b' } });
    expect(h.result.current.sending).toBe(false);
    expect(h.result.current.chat.messages).toEqual([]);
    await act(async () => {
      expect(await h.result.current.send('B')).toBe(true);
    });
    await act(async () => {
      finish(false);
      await first;
    });
    expect(h.result.current.chat.messages.at(-1)?.text).toBe('B');
    expect(h.result.current.sending).toBe(true);
  });
});
