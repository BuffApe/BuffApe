import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import drawnEn from '../../../../../apps/playground/prototype/0811/fu32d/words.en.ts';
import drawnEs from '../../../../../apps/playground/prototype/0811/fu32d/words.es.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { useTurnDraft } from '../studio/frame/useTurnDraft.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { BriefPage } from '../studio/loop/BriefPage.tsx';
import { useQuestionChoices } from './question-choices.ts';
import { StudioApp } from './StudioApp.tsx';

const translator = createI18n({ catalogs: [adminCatalog, studioCatalog] });
const t = translator.forLocale('en');
const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider translator={translator}>{children}</I18nProvider>
);
const question = drawnEn['fu32.pilot'];
const request = t('studio.questions.request', {
  question: t('studio.questions.numbered', {
    number: new Intl.NumberFormat('en').format(1),
    question,
  }),
});
const key = `1:${question}`;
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
const completed: Chat = {
  ...base,
  messages: [
    { from: 'you', text: request, at },
    { from: 'agent', text: 'A small pilot.', agent: 'codex', at },
    { from: 'system', text: '', end: { seconds: 1 }, at },
  ],
};

function deferred() {
  let resolve: (value: boolean) => void = () => {};
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it('two quick clicks while a new Brief chat is being sent make exactly one request', async () => {
  const pending = deferred();
  const saved: StudioState = {
    product: { name: 'Notes', branch: 'main' },
    agents: { file: { default: 'claude', work: {}, level: 'guide' }, found: [] },
    stack: { state: 'stopped', app: '', api: '', admin: '' },
    runs: {},
    seeds: [],
    chats: [],
    plan: {
      brief: {
        sections: {
          'The idea': 'Notes',
          'Open questions': `${question}\n${drawnEn['fu32.invite']}`,
        },
      },
      milestones: [],
      journeys: [],
      changes: [],
      brand: null,
    },
  };
  const sends: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/send')) {
      sends.push(String(init?.body));
      await pending.promise;
    }
    return Response.json(url.startsWith('/api/chats') ? base : saved);
  });
  const ui = render(
    <StudioApp
      token="local"
      fetch={fetch as typeof globalThis.fetch}
      every={20}
      dark={false}
      onDark={() => {}}
    />,
    { wrapper },
  );
  try {
    const buttons = await screen.findAllByRole('button', { name: t('studio.loop.choice.forMe') });
    const first = buttons.at(0);
    if (!first) throw new Error('Missing choice');
    fireEvent.click(first);
    await waitFor(() => expect(sends).toHaveLength(1));
    const current = screen.getAllByRole('button', { name: t('studio.loop.choice.forMe') });
    for (const button of current) fireEvent.click(button);
    expect(sends).toEqual([JSON.stringify({ text: request })]);
    for (const button of current) expect(button).toHaveProperty('disabled', true);
  } finally {
    // Unmounted first, so the studio's 20 ms polls stop: `await act(async …)` returns only once
    // React has no work left, and those polls give it new work on every pass of a slow machine.
    ui.unmount();
    await act(async () => {
      pending.resolve(true);
    });
  }
});

it('A to B to A never starts another choose send until the current send settles', async () => {
  const a = deferred();
  const b = deferred();
  const send = vi
    .fn<(text: string) => Promise<boolean>>()
    .mockReturnValueOnce(a.promise)
    .mockReturnValue(b.promise);
  const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
    wrapper,
    initialProps: { chat: base },
  });
  try {
    act(() => {
      void h.result.current.choose(question, 1);
    });
    h.rerender({ chat: { ...base, id: 'chat-b' } });
    act(() => {
      void h.result.current.choose(question, 1);
    });
    h.rerender({ chat: base });
    act(() => {
      void h.result.current.choose(question, 1);
    });
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => {
      a.resolve(true);
    });
    h.rerender({ chat: completed });
    await act(() => h.result.current.choose(question, 1));
    expect(send).toHaveBeenCalledTimes(1);
    h.rerender({ chat: { ...base, id: 'chat-b' } });
    act(() => {
      void h.result.current.choose(question, 1);
    });
    expect(send).toHaveBeenCalledTimes(2);
    await act(async () => {
      b.resolve(true);
    });
    h.rerender({ chat: { ...completed, id: 'chat-b' } });
    await act(() => h.result.current.choose(question, 1));
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => {
      a.resolve(true);
      b.resolve(true);
    });
  }
});

it('finds the last matching request and reply after history is trimmed', async () => {
  const old: Chat = {
    ...base,
    messages: [
      { from: 'you', text: 'Earlier question', at },
      { from: 'agent', text: 'Earlier answer', at },
      { from: 'system', text: '', end: { seconds: 1 }, at },
    ],
  };
  const send = vi.fn(async () => true);
  const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
    wrapper,
    initialProps: { chat: old },
  });
  await act(() => h.result.current.choose(question, 1));
  h.rerender({ chat: completed });
  expect(h.result.current.choices[key]).toMatchObject({
    status: 'delegated',
    answer: 'A small pilot.',
    agent: 'codex',
  });
  await act(() => h.result.current.choose(question, 1));
  expect(send).toHaveBeenCalledOnce();
});

it('a captured callback checks the latest page, transcript and sender', async () => {
  const first = vi.fn(async () => true);
  const second = vi.fn(async () => true);
  const h = renderHook(({ chat, send }) => useQuestionChoices(chat, send), {
    wrapper,
    initialProps: { chat: base, send: first },
  });
  const captured = h.result.current.choose;
  h.rerender({ chat: { ...base, page: 'plan' }, send: second });
  await act(() => captured(question, 1));
  expect(first).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();
  h.rerender({ chat: { ...base, state: 'running' }, send: second });
  await act(() => captured(question, 1));
  expect(first).not.toHaveBeenCalled();
  h.rerender({ chat: completed, send: second });
  await act(() => captured(question, 1));
  expect(second).not.toHaveBeenCalled();
  h.rerender({ chat: { ...base, id: 'chat-b' }, send: second });
  await act(() => captured(question, 1));
  expect(second).toHaveBeenCalledExactlyOnceWith(request);
  expect(first).not.toHaveBeenCalled();
});

it.each([
  ['same question words, different question key', 'Question A', '2:Question A'],
  ['different context, same question key', 'Question B', '1:Question A'],
])('a completed send keeps another draft with %s', async (_name, context, answerKey) => {
  const pending = deferred();
  const owner = {};
  const h = renderHook(() => useTurnDraft('draft-race', 'idle', () => pending.promise, { owner }));
  act(() => {
    h.result.current.answer('Question A', '1:Question A');
  });
  act(() => {
    h.result.current.composer.onChange('Same answer');
  });
  let sending: Promise<boolean> | undefined;
  act(() => {
    sending = h.result.current.send('Same answer');
  });
  act(() => {
    h.result.current.answer(context, answerKey);
  });
  act(() => {
    h.result.current.composer.onChange('Same answer');
  });
  await act(async () => {
    pending.resolve(true);
    await sending;
  });
  expect(h.result.current.composer.value).toBe('Same answer');
  expect(h.result.current.composer.context).toBe(context);
});

it('offers choices for the approved English and Spanish drawing questions verbatim', () => {
  for (const [locale, words] of [
    ['en', drawnEn],
    ['es', drawnEs],
  ] as const) {
    const i18n = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
    const ui = render(
      <I18nProvider translator={i18n}>
        <BriefPage
          level="guide"
          sample={{
            product: { name: 'Notes', agent: { name: 'Claude Code' } },
            brief: {
              what: '',
              who: [],
              questions: [words['fu32.pilot'], words['fu32.invite'], words['fu32.success']].map(
                (question) => ({ question }),
              ),
            },
          }}
          questionControls={{ onChoose: vi.fn() }}
          onAnswer={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(
      screen.getAllByRole('button', { name: i18n.forLocale(locale)('studio.loop.choice.forMe') }),
    ).toHaveLength(2);
    ui.unmount();
  }
});
