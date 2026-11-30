import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioActions } from '../../app/actions.ts';
import { briefProps } from '../../app/loop.ts';
import { StudioPages } from '../../app/pages.tsx';
import { useQuestionChoices } from '../../app/question-choices.ts';
import { questionKey } from '../../app/questions.ts';
import { StudioApp } from '../../app/StudioApp.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BriefPage } from './BriefPage.tsx';

function facts(prose: string): StudioState {
  return {
    product: { name: 'Notes', branch: 'main' },
    agents: { file: { default: 'claude', work: {}, level: 'guide' }, found: [] },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
    plan: {
      brief: { sections: { 'The idea': 'Notes', 'Open questions': prose } },
      milestones: [],
      journeys: [],
      changes: [],
      brand: null,
    },
  };
}
const emptyChat: Chat = {
  id: 'brief-chat',
  page: 'brief',
  work: 'planning',
  title: 'brief',
  agent: 'claude',
  state: 'idle',
  messages: [],
};

describe.each(['en', 'es'])('%s served questions', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = translator.forLocale(locale);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={translator}>{children}</I18nProvider>
  );
  const first =
    locale === 'en' ? 'Which milestone should we start with?' : '¿Con qué hito debemos empezar?';
  const second =
    locale === 'en'
      ? 'How should we invite the first founders?'
      : '¿Cómo deberíamos invitar a los primeros fundadores?';
  const text =
    locale === 'en'
      ? 'What would success mean in your first month?'
      : '¿Qué significaría tener éxito en tu primer mes?';
  const state = facts([first, second, text].join('\n'));
  const numberedRequest = () =>
    t('studio.questions.request', {
      question: t('studio.questions.numbered', {
        number: new Intl.NumberFormat(locale).format(1),
        question: first,
      }),
    });

  it('renders empty prose without an answer target through the served mapper', () => {
    for (const prose of [
      '',
      'None at the moment.',
      '- None at the moment!',
      'Ninguna por el momento.',
      'No hay preguntas abiertas.',
    ]) {
      const r = render(
        <StudioPages state={facts(prose)} page="brief" actions={studioActions(vi.fn())} />,
        { wrapper },
      );
      expect(screen.getByText(t('studio.questions.empty'))).toBeTruthy();
      expect(screen.queryByRole('button', { name: t('studio.loop.planning.answer') })).toBeNull();
      r.unmount();
    }
  });

  it('offers one-choice controls only for choices and focuses the selected question through chat', () => {
    const answer = vi.fn();
    const choose = vi.fn();
    const actions = { ...studioActions(vi.fn()), answerInChat: answer, chooseQuestion: choose };
    render(<StudioPages state={state} page="brief" actions={actions} />, { wrapper });
    expect(screen.getAllByRole('button', { name: t('studio.loop.choice.forMe') })).toHaveLength(2);
    const question = screen.getByText(text).closest('li');
    if (!question) throw new Error('Missing free-text question');
    expect(
      within(question).queryByRole('button', { name: t('studio.loop.choice.forMe') }),
    ).toBeNull();
    fireEvent.click(
      within(question).getByRole('button', { name: t('studio.loop.planning.answer') }),
    );
    expect(answer).toHaveBeenCalledExactlyOnceWith(text, questionKey(text, 3));
    const button = screen.getAllByRole('button', { name: t('studio.loop.choice.forMe') }).at(0);
    if (!button) throw new Error('Missing choice');
    fireEvent.click(button);
    expect(choose).toHaveBeenCalledExactlyOnceWith(first, 1);
    expect(screen.getByText(t('studio.questions.boundary'))).toBeTruthy();
  });

  function harness(send = vi.fn<(text: string) => Promise<boolean>>(async () => true)) {
    const hook = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: emptyChat },
    });
    const view = () => (
      <BriefPage
        sample={briefProps(state)}
        level="guide"
        onAnswer={vi.fn()}
        questionControls={{
          choices: hook.result.current.choices,
          onChoose: hook.result.current.choose,
        }}
      />
    );
    const ui = render(view(), { wrapper });
    const refresh = () => ui.rerender(view());
    const complete = (request: string, failed = false, earlier: Chat['messages'] = []) => {
      hook.rerender({
        chat: {
          ...emptyChat,
          state: failed ? 'failed' : 'idle',
          messages: [
            ...earlier,
            { from: 'you', text: request, at: '2026-11-12T12:00:00Z' },
            { from: 'agent', text: 'Start with a small pilot.', at: '2026-11-12T12:00:01Z' },
            { from: 'system', text: '', at: '2026-11-12T12:00:02Z', end: { failed, seconds: 1 } },
          ],
        },
      });
      refresh();
    };
    return { hook, refresh, complete, send };
  }

  it('renders a completed reply, refuses another delegation and preserves the approval level', async () => {
    const h = harness();
    await act(() => h.hook.result.current.choose(first));
    h.hook.rerender({
      chat: {
        ...emptyChat,
        state: 'running',
        messages: [{ from: 'you', text: numberedRequest(), at: '2026-11-12T12:00:00Z' }],
      },
    });
    h.refresh();
    expect(h.send).toHaveBeenCalledExactlyOnceWith(numberedRequest());
    expect(screen.getByText(t('studio.questions.pending'))).toBeTruthy();
    expect(h.hook.result.current.choices[questionKey(second, 2)]).toBeUndefined();
    h.complete(numberedRequest());
    expect(screen.getByText('Start with a small pilot.')).toBeTruthy();
    const change = screen.getByRole('button', { name: t('studio.questions.change') });
    expect(change).toBeTruthy();
    await act(() => h.hook.result.current.choose(first));
    expect(h.send).toHaveBeenCalledOnce();
    expect(state.agents.file?.level).toBe('guide');
    expect(h.hook.result.current.choices[questionKey(first, 1)]?.status).toBe('delegated');
    expect(h.hook.result.current.choices[questionKey(second, 2)]).toBeUndefined();
  });

  it('preserves a failed question and retry, taking the last matching request turn', async () => {
    const send = vi.fn<(text: string) => Promise<boolean>>().mockResolvedValue(true);
    const h = harness(send);
    await act(() => h.hook.result.current.choose(first));
    const request = numberedRequest();
    h.complete(request, true);
    expect(screen.getByText(t('studio.questions.failed'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('studio.questions.retry') })).toBeTruthy();
    await act(() => h.hook.result.current.choose(first));
    h.hook.rerender({
      chat: {
        ...emptyChat,
        state: 'running',
        messages: [
          { from: 'you', text: request, at: 'old' },
          { from: 'system', text: '', at: 'old', end: { failed: true, seconds: 1 } },
          { from: 'you', text: request, at: '2026-11-12T12:00:03Z' },
        ],
      },
    });
    h.refresh();
    expect(h.hook.result.current.choices[questionKey(first, 1)]?.status).toBe('pending');
    expect(screen.queryByText('Start with a small pilot.')).toBeNull();
    h.complete(request, false, [
      { from: 'you', text: request, at: 'old' },
      { from: 'agent', text: 'Old reply', at: 'old' },
      { from: 'system', text: '', at: 'old', end: { failed: true, seconds: 1 } },
    ]);
    expect(h.hook.result.current.choices[questionKey(first, 1)]?.status).toBe('delegated');
    expect(screen.queryByText('Old reply')).toBeNull();
  });

  it('wires the real composer and one suggestion turn without any approval or level write', async () => {
    const saved = facts(`${first}\n${second}\n${text}`);
    saved.chats = [{ id: emptyChat.id, title: 'brief', agent: 'claude', state: 'idle' }];
    let chat = emptyChat;
    const posts: { url: string; body: unknown }[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        posts.push({ url, body });
        chat = {
          ...emptyChat,
          messages: [
            { from: 'you', text: body.text, at: '2026-11-12T12:00:00Z' },
            { from: 'agent', text: 'Start with a small pilot.', at: '2026-11-12T12:00:01Z' },
            { from: 'system', text: '', at: '2026-11-12T12:00:02Z', end: { seconds: 1 } },
          ],
        };
        return Response.json(chat);
      }
      return Response.json(url.startsWith('/api/chats/') ? chat : saved);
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
    const question = (await screen.findByText(text)).closest('li');
    if (!question) throw new Error('Missing question');
    fireEvent.click(
      within(question).getByRole('button', { name: t('studio.loop.planning.answer') }),
    );
    const composer = screen.getByRole('textbox', { name: /^(About|Sobre):/ });
    expect(document.activeElement).toBe(composer);
    expect(posts).toEqual([]);
    const pilot = screen.getByText(first).closest('li');
    if (!pilot) throw new Error('Missing choice');
    const choose = within(pilot).getByRole('button', { name: t('studio.loop.choice.forMe') });
    fireEvent.click(choose);
    fireEvent.click(choose);
    await within(pilot).findByText('Start with a small pilot.');
    expect(posts).toEqual([
      {
        url: `/api/chats/${emptyChat.id}/send`,
        body: { text: numberedRequest() },
      },
    ]);
    fireEvent.click(within(pilot).getByRole('button', { name: t('studio.questions.change') }));
    expect(document.activeElement).toBe(composer);
    expect(saved.agents.file?.level).toBe('guide');
    expect(within(pilot).queryByRole('button', { name: t('studio.loop.choice.forMe') })).toBeNull();
  });
});
