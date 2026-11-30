import type { Chat } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import drawnEn from '../../../../../apps/playground/prototype/0811/fu32d/words.en.ts';
import drawnEs from '../../../../../apps/playground/prototype/0811/fu32d/words.es.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { BriefPage } from '../studio/loop/BriefPage.tsx';
import { useEcho } from './chat-session.ts';
import { useQuestionChoices } from './question-choices.ts';

const base: Chat = {
  id: 'brief-a',
  page: 'brief',
  title: 'brief',
  work: 'planning',
  agent: 'claude',
  state: 'idle',
  messages: [],
};
const at = '2026-11-12T12:00:00Z';

describe.each(['en', 'es'] as const)('%s bounded choice acknowledgement', (locale) => {
  const words = locale === 'en' ? drawnEn : drawnEs;
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = translator.forLocale(locale);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={translator}>{children}</I18nProvider>
  );
  const first = words['fu32.pilot'];
  const second = words['fu32.invite'];
  const sample = {
    product: { name: 'Notes', agent: { name: 'Claude Code' } },
    brief: { what: '', who: [], questions: [{ question: first }, { question: second }] },
  };

  it('times out an unacknowledged success at ten seconds, clears the echo and offers Retry', async () => {
    vi.useFakeTimers();
    const send = vi.fn(async () => true);
    function Subject() {
      const echo = useEcho(base, send);
      const choices = useQuestionChoices(base, echo.send, echo.clear);
      return (
        <>
          <BriefPage
            sample={sample}
            level="guide"
            onAnswer={vi.fn()}
            questionControls={{
              choices: choices.choices,
              onChoose: choices.choose,
              busy: choices.sending || echo.sending,
            }}
          />
          <aside aria-label="Local echo">
            {echo.chat.messages.map((message) => (
              <span key={message.at}>{message.text}</span>
            ))}
          </aside>
        </>
      );
    }
    const view = render(<Subject />, { wrapper });
    try {
      const choose = screen.getAllByRole('button', { name: t('studio.loop.choice.forMe') }).at(0);
      if (!choose) throw new Error('Missing choice');
      await act(async () => {
        fireEvent.click(choose);
      });
      expect(screen.getByRole('complementary', { name: 'Local echo' }).textContent).toContain(
        first,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9_999);
      });
      for (const button of screen.getAllByRole('button', { name: t('studio.loop.choice.forMe') }))
        expect(button).toHaveProperty('disabled', true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(screen.getByRole('alert').textContent).toBe(t('studio.questions.failed'));
      expect(screen.getByRole('complementary', { name: 'Local echo' }).textContent).toBe('');
      const retry = screen.getByRole('button', { name: t('studio.questions.retry') });
      expect(retry).toHaveProperty('disabled', false);
      await act(async () => {
        fireEvent.click(retry);
      });
      expect(send).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it('releases when Brief A leaves for an empty-id Plan chat and does not re-latch on return', async () => {
    const send = vi.fn(async () => true);
    const h = renderHook(({ chat }) => useQuestionChoices(chat, send), {
      wrapper,
      initialProps: { chat: base },
    });
    await act(() => h.result.current.choose(first, 1));
    expect(h.result.current.sending).toBe(true);
    h.rerender({ chat: { ...base, page: 'plan', id: '' } });
    expect(h.result.current.sending).toBe(false);
    h.rerender({ chat: base });
    expect(h.result.current.sending).toBe(false);
    await act(() => h.result.current.choose(first, 1));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('keeps question two once with its result after question one is removed from saved prose', () => {
    const request = t('studio.questions.request', {
      question: t('studio.questions.numbered', {
        number: new Intl.NumberFormat(locale).format(2),
        question: second,
      }),
    });
    const chat: Chat = {
      ...base,
      messages: [
        { from: 'you', text: request, at },
        { from: 'agent', agent: 'codex', text: 'Invite a small pilot.', at },
        { from: 'system', text: '', end: { seconds: 1 }, at },
      ],
    };
    const send = vi.fn(async () => true);
    function Subject({ questions }: { questions: { question: string }[] }) {
      const choices = useQuestionChoices(chat, send);
      return (
        <BriefPage
          sample={{ ...sample, brief: { ...sample.brief, questions } }}
          level="guide"
          onAnswer={vi.fn()}
          questionControls={{
            choices: choices.choices,
            onChoose: choices.choose,
            busy: choices.sending,
          }}
        />
      );
    }
    const view = render(<Subject questions={sample.brief.questions} />, { wrapper });
    expect(screen.getByText('Invite a small pilot.')).toBeTruthy();
    view.rerender(<Subject questions={[{ question: second }]} />);
    const headings = screen.getAllByRole('heading', { name: second });
    expect(headings).toHaveLength(1);
    const card = headings.at(0)?.closest('li');
    if (!card) throw new Error('Missing question card');
    expect(within(card).getByText('Invite a small pilot.')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: t('studio.loop.choice.forMe') })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});
