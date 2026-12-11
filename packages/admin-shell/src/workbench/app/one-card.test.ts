import type { Chat, FreshReview } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { studioActions } from './actions.ts';
import { freshActions } from './fresh.ts';
import {
  answersMessage,
  fixMessage,
  lastEnd,
  noneHandled,
  oneItems,
  turnsStarted,
} from './one-card.ts';
import { studioPost } from './studio-post.ts';

const at = '2026-12-01T12:00:00.000Z';
const t = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' }).forLocale('en');

function chat(fields: Partial<Chat> = {}): Chat {
  return {
    id: 'brief-chat',
    title: 'Brief',
    work: 'planning',
    page: 'brief',
    agent: 'claude',
    state: 'idle',
    messages: [],
    ...fields,
  };
}

const waiting = {
  question: 'Who pays?',
  questions: [{ question: 'Who pays?', recommend: 'The team' }, { question: 'Which phone?' }],
  at,
  turn: 'turn-1',
};
const review = (answers: (undefined | 'taken' | 'left')[]): FreshReview => ({
  state: 'done',
  agent: 'claude',
  at,
  seconds: 9,
  findings: answers.map((answer, i) => ({
    id: `f-${i}`,
    text: `Finding ${i}`,
    ...(answer ? { answer } : {}),
  })),
});

describe('what the step’s card asks, in order', () => {
  it('asks the questions, then the second look, then the choices, then the step', () => {
    const items = oneItems(
      chat({ waiting, chosen: { items: ['Teal'], at, turn: 'turn-1' } }),
      review([undefined, 'taken']),
      noneHandled,
      true,
    );
    expect(items.map((item) => item.kind)).toEqual(['ask', 'look', 'choices', 'step']);
    expect(items[0]).toMatchObject({ key: 'turn-1@2026-12-01T12:00:00.000Z', at: 0 });
    // A finding already answered on the server is not asked again.
    expect(items[1]).toMatchObject({ findings: [{ id: 'f-0', text: 'Finding 0' }] });
  });

  it('asks nothing of a running turn and nothing it has handled; kept choices are gone', () => {
    const running = chat({ state: 'running', waiting });
    expect(oneItems(running, undefined, noneHandled, false)).toEqual([]);
    const handled = {
      sent: new Set(['turn-1@2026-12-01T12:00:00.000Z']),
      findings: new Set(['f-0']),
      kept: 'turn-1@2026-12-01T12:00:00.000Z',
    };
    const chosen = { items: ['Teal'], at, turn: 'turn-1' };
    expect(oneItems(chat({ waiting, chosen }), review([undefined]), handled, false)).toEqual([]);
    expect(
      oneItems(chat({ chosen: { ...chosen, kept: true } }), undefined, noneHandled, false),
    ).toEqual([]);
  });

  it('moves to the next question as answers come in, and an older turn’s question stands alone', () => {
    const key = 'turn-1@2026-12-01T12:00:00.000Z';
    const asked = { ...noneHandled, asked: { key, answers: ['The team'] } };
    expect(oneItems(chat({ waiting }), undefined, asked, false)[0]).toMatchObject({ at: 1 });
    const older = chat({ waiting: { question: 'Who pays?', at, turn: 'turn-0' } });
    expect(oneItems(older, undefined, noneHandled, false)[0]).toMatchObject({
      questions: [{ question: 'Who pays?' }],
    });
  });

  it('a running or failed second look asks nothing', () => {
    const running: FreshReview = { state: 'running', agent: 'claude', at, findings: [] };
    expect(oneItems(undefined, running, noneHandled, false)).toEqual([]);
    expect(
      oneItems(undefined, { ...review([undefined]), state: 'failed' }, noneHandled, false),
    ).toEqual([]);
  });
});

describe('the messages the card sends', () => {
  it('sends a set of answers as one message, a line per question', () => {
    expect(answersMessage(waiting.questions, ['The team', 'Both'], t)).toBe(
      'Who pays? — The team\nWhich phone? — Both',
    );
  });

  it('lists the findings to fix under one line', () => {
    expect(fixMessage([{ text: 'Name who pays.' }, { text: 'Add the failure path.' }], t)).toBe(
      'Fix these 2 things from the second look:\n- Name who pays.\n- Add the failure path.',
    );
    expect(fixMessage([{ text: 'Name who pays.' }], t)).toBe(
      'Fix this thing from the second look:\n- Name who pays.',
    );
  });

  it('counts the turns a person started and reads the last one’s end', () => {
    const messages: Chat['messages'] = [
      { from: 'you', text: 'Write it', at },
      { from: 'agent', text: 'Done', at, end: { seconds: 4 } },
      { from: 'you', text: 'A note', at, comment: true },
      { from: 'you', text: 'Fix it', at },
    ];
    expect(turnsStarted(chat({ messages }))).toBe(2);
    // The last turn has no end yet.
    expect(lastEnd(chat({ messages }))).toBeUndefined();
    const ended = [
      ...messages,
      { from: 'agent' as const, text: 'Fixed', at, end: { seconds: 34 } },
    ];
    expect(lastEnd(chat({ messages: ended }))).toEqual({ seconds: 34 });
    expect(lastEnd(chat({ messages: ended, state: 'running' }))).toBeUndefined();
  });
});

describe('the calls behind the card', () => {
  it('answers several findings at once and asks for a second look again', async () => {
    const post = vi.fn(async (path: string) =>
      path.endsWith('/again') ? { started: true } : { ok: true },
    );
    const fresh = freshActions(vi.fn(), {}, post);
    expect(await fresh.answers('plan', ['f-0', 'f-2'], 'take')).toBe(true);
    expect(post).toHaveBeenCalledWith(
      '/api/fresh/plan/answers',
      { ids: ['f-0', 'f-2'], answer: 'take' },
      undefined,
      false,
    );
    expect(await fresh.again('plan')).toBe(true);
    expect(post).toHaveBeenLastCalledWith('/api/fresh/plan/again', undefined, undefined, false);
    post.mockResolvedValue({ error: 'The step’s chat is working.' } as never);
    expect(await fresh.answers('plan', ['f-0'], 'leave')).toBe('The step’s chat is working.');
    expect(await fresh.again('plan')).toBe('The step’s chat is working.');
    post.mockResolvedValue(undefined as never);
    expect(await fresh.again('plan')).toBe('');
  });

  it('keeps the list of choices the person saw, by its turn', async () => {
    const post = vi.fn(async () => ({ ok: true }));
    const actions = studioActions(post);
    expect(await actions.keepChosen?.('brief-chat', 'turn-1')).toBe(true);
    expect(post).toHaveBeenCalledWith(
      '/api/chats/brief-chat/chosen/keep',
      { turn: 'turn-1' },
      undefined,
      false,
    );
    // A newer list replaced it (409): not kept.
    post.mockResolvedValue({ error: 'Newer choices replaced these.' } as never);
    expect(await actions.keepChosen?.('brief-chat', 'turn-1')).toBe(false);
    post.mockResolvedValue(undefined as never);
    expect(await actions.keepChosen?.('brief-chat', 'turn-1')).toBe(false);
  });
});

describe('the card’s sends are quiet', () => {
  it('a busy answer to the card’s send sets no page-wide notice; a plain send still does', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ error: 'Another turn is running.' }, { status: 409 }),
    );
    const setDetail = vi.fn();
    const actions = studioActions(
      studioPost(fetch as typeof globalThis.fetch, {}, vi.fn(), setDetail, vi.fn(), 'offline'),
    );
    expect(
      await actions.send(
        'brief-chat',
        'Who pays? — The team',
        undefined,
        undefined,
        undefined,
        true,
      ),
    ).toBe(false);
    expect(setDetail).not.toHaveBeenCalled();
    expect(await actions.send('brief-chat', 'Who pays? — The team')).toBe(false);
    expect(setDetail).toHaveBeenCalledOnce();
  });

  it('a card’s send lost on the network leaves the page-wide offline notice to the next read', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const setTrouble = vi.fn();
    const setDetail = vi.fn();
    const actions = studioActions(
      studioPost(fetch as typeof globalThis.fetch, {}, vi.fn(), setDetail, setTrouble, 'offline'),
    );
    const quiet = await actions.send('brief-chat', 'Fix', undefined, undefined, true, true);
    expect(quiet).toBe(false);
    expect(setTrouble).not.toHaveBeenCalled();
    expect(setDetail).not.toHaveBeenCalled();
    await actions.send('brief-chat', 'Fix');
    expect(setDetail.mock.calls.length + setTrouble.mock.calls.length).toBe(1);
  });
});
