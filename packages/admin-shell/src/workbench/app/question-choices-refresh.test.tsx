import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import drawnEn from '../../../../../apps/playground/prototype/0811/fu32d/words.en.ts';
import drawnEs from '../../../../../apps/playground/prototype/0811/fu32d/words.es.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { BriefPage } from '../studio/loop/BriefPage.tsx';
import { studioActions } from './actions.ts';
import { CHOICE_ACK_WAIT_MS, useQuestionChoices } from './question-choices.ts';
import { StudioApp } from './StudioApp.tsx';
import { studioPost } from './studio-post.ts';

const chat: Chat = {
  id: 'brief-a',
  page: 'brief',
  title: 'brief',
  work: 'planning',
  agent: 'claude',
  state: 'idle',
  messages: [],
};
function gate() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe.each(['en', 'es'] as const)('%s choose send with auxiliary refresh', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = translator.forLocale(locale);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={translator}>{children}</I18nProvider>
  );
  const question = (locale === 'en' ? drawnEn : drawnEs)['fu32.pilot'];
  const sample = {
    product: { name: 'Notes', agent: { name: 'Claude Code' } },
    brief: { what: '', who: [], questions: [{ question }] },
  };

  it('starts the served acknowledgement timeout after POST 200 even while the studio refresh is stalled', async () => {
    vi.useFakeTimers();
    const stalled = gate();
    const state: StudioState = {
      product: { name: 'Notes', branch: 'main' },
      agents: { file: { default: 'claude', level: 'guide', work: {} }, found: [] },
      stack: { state: 'stopped', app: '', api: '', admin: '' },
      runs: {},
      seeds: [],
      chats: [{ id: chat.id, title: 'brief', agent: 'claude', state: 'idle' }],
      plan: {
        brief: { sections: { 'The idea': 'Notes', 'Open questions': question } },
        changes: [],
        milestones: [],
        journeys: [],
        brand: null,
      },
    };
    let posts = 0;
    let refreshes = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/send')) {
        posts++;
        return Response.json({ ok: true });
      }
      if (url === '/api/studio') {
        if (posts) {
          refreshes++;
          await stalled.promise;
        }
        return Response.json(state);
      }
      return Response.json(chat);
    });
    const view = render(
      <StudioApp
        token="local"
        fetch={fetch as typeof globalThis.fetch}
        every={1000}
        dark={false}
        onDark={() => {}}
      />,
      { wrapper },
    );
    try {
      await act(async () => {});
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: t('studio.loop.choice.forMe') }));
      });
      expect(posts).toBe(1);
      expect(refreshes).toBeGreaterThan(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(CHOICE_ACK_WAIT_MS);
      });
      const card = screen.getByRole('heading', { name: question }).closest('li');
      if (!card) throw new Error('Missing question card');
      expect(within(card).getByRole('alert').textContent).toBe(t('studio.questions.failed'));
      const retry = screen.getByRole('button', { name: t('studio.questions.retry') });
      expect(retry).toHaveProperty('disabled', false);
      await act(async () => {
        fireEvent.click(retry);
      });
      expect(posts).toBe(2);
    } finally {
      view.unmount();
      await act(async () => {
        stalled.resolve();
      });
      vi.useRealTimers();
    }
  });

  it('shows failed and Retry immediately when a question send returns false with no earlier state', async () => {
    const send = vi.fn(async () => false);
    function Subject() {
      const choices = useQuestionChoices(chat, send);
      return (
        <BriefPage
          sample={sample}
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
    render(<Subject />, { wrapper });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('studio.loop.choice.forMe') }));
    });
    expect(screen.getByRole('alert').textContent).toBe(t('studio.questions.failed'));
    const retry = screen.getByRole('button', { name: t('studio.questions.retry') });
    expect(retry).toHaveProperty('disabled', false);
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(send).toHaveBeenCalledTimes(2);
  });
});

it('only the choose opt-out resolves before refresh; ordinary sends keep waiting for it', async () => {
  const stalled = gate();
  const post = studioPost(
    vi.fn(async () => Response.json({ ok: true })) as typeof globalThis.fetch,
    {},
    () => stalled.promise,
    vi.fn(),
    vi.fn(),
    'Offline',
  );
  const actions = studioActions(post);
  let ordinaryDone = false;
  let chooseDone = false;
  const ordinary = actions.send('ordinary', 'Words').then(() => {
    ordinaryDone = true;
  });
  const choose = actions.send('choice', 'Words', false).then(() => {
    chooseDone = true;
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(chooseDone).toBe(true);
    expect(ordinaryDone).toBe(false);
  } finally {
    stalled.resolve();
    await Promise.all([ordinary, choose]);
  }
  expect(ordinaryDone).toBe(true);
});
