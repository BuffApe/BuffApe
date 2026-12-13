import type { Chat, FreshReview, NewChat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { type StudioActions, studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { at, LoopLocale, loopFacts } from './test/loop-fixture.tsx';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});
const t = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' }).forLocale('en');

function stepChat(fields: Partial<Chat> = {}): Chat {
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

const waiting = (questions: { question: string; context?: string; recommend?: string }[]) => ({
  question: questions[0]?.question ?? 'Who pays?',
  questions,
  at,
  turn: 'turn-1',
});

interface Setup {
  chat?: Chat;
  state?: StudioState;
  page?: 'brief' | 'plan';
  actions?: StudioActions;
  onStep?: (body: NewChat, text: string, fresh?: boolean, quiet?: boolean) => unknown;
}

function show({ chat, state = loopFacts(), page = 'brief', actions, onStep }: Setup) {
  const acts = actions ?? studioActions(vi.fn(async () => undefined));
  const step = onStep ?? vi.fn(async () => true);
  const view = (next: Setup) => (
    <LoopLocale>
      <StudioPages
        state={next.state ?? state}
        page={next.page ?? page}
        actions={acts}
        onStep={step}
        {...((next.chat ?? chat) ? { stepChat: next.chat ?? chat } : {})}
      />
    </LoopLocale>
  );
  const shown = render(view({}));
  return {
    ...shown,
    onStep: step,
    actions: acts,
    again: (next: Setup) => shown.rerender(view(next)),
  };
}

// The card: "Your turn", or named for the agent while it works.
const card = () => screen.getByRole('region', { name: /Your turn|is working/ });
const press = (name: string) => fireEvent.click(within(card()).getByRole('button', { name }));
/** Answers the decision shown in the person's own words. */
function write(words: string, box = t('studio.one.reply.label')) {
  fireEvent.change(within(card()).getByRole('textbox', { name: box }), {
    target: { value: words },
  });
  press(t('studio.one.decide.use'));
}
const sendAll = (count: number) => press(t('studio.one.decide.send', { count }));
const heading = () => within(card()).getByRole('heading', { level: 2 }).textContent;

describe('the step’s decisions, in one card and one batch', () => {
  const chosen = {
    items: [{ choice: 'A teal brand' }, { choice: 'Email sign-in' }],
    at,
    turn: 'turn-1',
  };
  const questions = [
    { question: 'Who pays for it?', context: 'It sets who sees the bill.', recommend: 'The team' },
    { question: 'Which phones?', recommend: 'Both' },
  ];

  it('shows why a choice matters and what changing it would mean; without that, what Keep and Change do', () => {
    const why =
      'Your first version is ready sooner. Change it if your customers rarely read email.';
    const items = [
      { choice: 'Reminders by email first', context: why },
      { choice: 'A teal brand' },
    ];
    show({ chat: stepChat({ chosen: { items, at, turn: 'turn-1' } }) });
    expect(heading()).toBe('Reminders by email first');
    expect(within(card()).getByText(why)).toBeTruthy();
    const lead = t('studio.one.decide.choseLead', { agent: 'Claude Code' });
    expect(lead).toBe(
      'Keep it and Claude Code goes ahead with it. Change it to tell Claude Code what you want instead.',
    );
    expect(within(card()).queryByText(lead)).toBeNull();
    press(t('studio.one.decide.keep'));
    expect(heading()).toBe('A teal brand');
    expect(within(card()).getByText(lead)).toBeTruthy();
  });

  it('asks the questions and Autopilot’s choices in turn, sends nothing until all are answered, then one message and the keep', async () => {
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => true);
    actions.keepChosen = keep;
    const { onStep } = show({ chat: stepChat({ waiting: waiting(questions), chosen }), actions });
    expect(within(card()).getByText('Claude Code asks · 1 of 4')).toBeTruthy();
    expect(heading()).toBe('Who pays for it?');
    expect(within(card()).getByText('It sets who sees the bill.')).toBeTruthy();
    press('The team');
    expect(heading()).toBe('Which phones?');
    press(t('studio.one.ask.other'));
    write('Only iPhone');
    expect(
      within(card()).getByText(
        t('studio.one.decide.chose', { agent: 'Claude Code', n: 3, total: 4 }),
      ),
    ).toBeTruthy();
    expect(heading()).toBe('A teal brand');
    press(t('studio.one.decide.keep'));
    expect(heading()).toBe('Email sign-in');
    press(t('studio.one.chose.change'));
    write('Sign-in codes by text', t('studio.one.reply.change'));
    // Every decision has an answer: the review lists them, and still nothing has gone.
    expect(heading()).toBe(t('studio.one.decide.review'));
    const list = within(card()).getByRole('list', { name: t('studio.one.decide.list') });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Who pays for it?The teamChange',
      'Which phones?Only iPhoneChange',
      `A teal brand${t('studio.one.decide.kept')}Change`,
      'Email sign-inSign-in codes by textChange',
    ]);
    expect(onStep).not.toHaveBeenCalled();
    expect(keep).not.toHaveBeenCalled();
    sendAll(4);
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'Who pays for it? — The team\nWhich phones? — Only iPhone\nChange “Email sign-in”: Sign-in codes by text',
        undefined,
        true,
      ),
    );
    expect(onStep).toHaveBeenCalledOnce();
    expect(keep).toHaveBeenCalledExactlyOnceWith('brief-chat', 'turn-1');
    // Kept first: the chat refuses a keep once its turn runs.
    expect(keep.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(onStep).mock.invocationCallOrder[0] ?? 0,
    );
    expect(await screen.findByText(t('studio.one.done.answered', { count: 4 }))).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
  });

  it('Back changes an earlier answer, and the review’s Change does too', async () => {
    const { onStep } = show({ chat: stepChat({ waiting: waiting(questions) }) });
    expect(within(card()).queryByRole('button', { name: t('studio.one.decide.back') })).toBeNull();
    press('The team');
    press(t('studio.one.decide.back'));
    expect(heading()).toBe('Who pays for it?');
    expect(
      within(card()).getByText(t('studio.one.decide.yours').replace('{answer}', 'The team')),
    ).toBeTruthy();
    press(t('studio.one.ask.other'));
    write('Each member');
    expect(heading()).toBe('Which phones?');
    press('Both');
    expect(within(card()).getByText('Each member')).toBeTruthy();
    press(t('studio.one.decide.changeAbout').replace('{item}', 'Who pays for it?'));
    expect(heading()).toBe('Who pays for it?');
    press('The team');
    expect(heading()).toBe(t('studio.one.decide.review'));
    sendAll(2);
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'Who pays for it? — The team\nWhich phones? — Both',
        undefined,
        true,
      ),
    );
    expect(onStep).toHaveBeenCalledOnce();
  });

  it('keeps the answers through a poll and a page drawn again', async () => {
    const chat = stepChat({ waiting: waiting(questions) });
    const first = show({ chat });
    press('The team');
    // A poll reads the same questions again, as new objects.
    await act(async () => first.again({ chat: { ...chat, messages: [] }, state: loopFacts() }));
    expect(heading()).toBe('Which phones?');
    first.unmount();
    // The page is drawn again: the card opens where the person left it.
    const { onStep } = show({ chat: stepChat({ waiting: waiting(questions) }) });
    expect(heading()).toBe('Which phones?');
    press('Both');
    sendAll(2);
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'Who pays for it? — The team\nWhich phones? — Both',
        undefined,
        true,
      ),
    );
  });

  it('one press sends: a second press does nothing, and the button says Sending at once', async () => {
    let went: (value: boolean) => void = () => {};
    const onStep = vi.fn(() => new Promise<boolean>((resolve) => (went = resolve)));
    show({ chat: stepChat({ waiting: waiting(questions.slice(1)) }), onStep });
    press('Both');
    const send = within(card()).getByRole('button', {
      name: t('studio.one.decide.send', { count: 1 }),
    });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(within(card()).getByRole('button', { name: t('studio.one.sending') })).toHaveProperty(
      'disabled',
      true,
    );
    await act(async () => went(true));
    expect(onStep).toHaveBeenCalledOnce();
  });

  it('with no recommendation, answering in your own words is the primary', async () => {
    const chat = stepChat({ waiting: { question: 'What is it called?', at, turn: 'turn-0' } });
    const { onStep } = show({ chat });
    expect(within(card()).getByText('Claude Code asks')).toBeTruthy();
    expect(within(card()).queryByText(/asks · /)).toBeNull();
    // It says what it does: the person writes their answer; there is no other answer to differ from.
    expect(within(card()).queryByRole('button', { name: t('studio.one.ask.other') })).toBeNull();
    press('Write your answer');
    write('Jot');
    sendAll(1);
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'What is it called? — Jot',
        undefined,
        true,
      ),
    );
  });

  it('choices all kept send no message: Keep marks them, and the card folds to one line', async () => {
    const post = vi.fn(async () => undefined);
    const actions = studioActions(post);
    const keep = vi.fn(async () => true);
    actions.keepChosen = keep;
    const { onStep } = show({ chat: stepChat({ chosen }), actions });
    press(t('studio.one.decide.keep'));
    press(t('studio.one.decide.keep'));
    sendAll(2);
    await waitFor(() => expect(keep).toHaveBeenCalledWith('brief-chat', 'turn-1'));
    // Only the keep route: no message, empty or not, so no agent turn.
    expect(keep).toHaveBeenCalledTimes(1);
    expect(onStep).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(await screen.findByText(t('studio.one.done.kept', { count: 2 }))).toBeTruthy();
    expect(screen.queryByText('A teal brand')).toBeNull();
  });

  it('a list replaced while its keeps waited shows the new list, with no error', async () => {
    const running = stepChat({
      state: 'running',
      chosen,
      messages: [{ from: 'you', text: 'Change the sign-in', at }],
    });
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => false);
    actions.keepChosen = keep;
    const { again } = show({ chat: running, actions });
    press(t('studio.one.decide.keep'));
    press(t('studio.one.decide.keep'));
    sendAll(2);
    // The turn ends having listed again the choices that still stand.
    const replaced = {
      ...running,
      state: 'idle' as const,
      chosen: {
        items: [{ choice: 'A teal brand' }, { choice: 'Sign-in codes' }],
        at,
        turn: 'turn-2',
      },
      messages: [
        ...running.messages,
        { from: 'agent' as const, text: 'Changed', at, end: { seconds: 8 } },
      ],
    };
    await act(async () => again({ chat: replaced }));
    expect(heading()).toBe('A teal brand');
    expect(keep).not.toHaveBeenCalled();
    expect(screen.queryByText(t('studio.one.failed'))).toBeNull();
    expect(screen.queryByText(t('studio.one.next.keep', { count: 2 }))).toBeNull();
    // Nothing was typed, so nothing comes back in a box.
    expect(within(card()).queryByRole('textbox')).toBeNull();
  });

  it('a list replaced while a typed Change waited gives the words back, saying why', async () => {
    const running = stepChat({
      state: 'running',
      chosen,
      messages: [{ from: 'you', text: 'Change the sign-in', at }],
    });
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => true);
    actions.keepChosen = keep;
    const { again, onStep } = show({ chat: running, actions });
    press(t('studio.one.decide.keep'));
    press(t('studio.one.chose.change'));
    write('Sign-in codes by text', t('studio.one.reply.change'));
    sendAll(2);
    const replaced = {
      ...running,
      state: 'idle' as const,
      chosen: {
        items: [{ choice: 'A teal brand' }, { choice: 'Sign-in codes' }],
        at,
        turn: 'turn-2',
      },
      messages: [
        ...running.messages,
        { from: 'agent' as const, text: 'Changed', at, end: { seconds: 8 } },
      ],
    };
    await act(async () => again({ chat: replaced }));
    expect(keep).not.toHaveBeenCalled();
    expect(onStep).not.toHaveBeenCalled();
    const box = within(card()).getByRole('textbox', {
      name: t('studio.one.reply.change'),
    }) as HTMLTextAreaElement;
    expect(box.value).toBe('Change “Email sign-in”: Sign-in codes by text');
    expect(
      within(card()).getByText(t('studio.one.decide.again', { agent: 'Claude Code' })),
    ).toBeTruthy();
    press(t('studio.one.reply.sendChange'));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'Change “Email sign-in”: Sign-in codes by text',
        undefined,
        true,
      ),
    );
    // Then the new list asks.
    expect(within(card()).getByRole('heading', { name: 'A teal brand' })).toBeTruthy();
  });

  it('a question replaced while its own-words answer waited gives the words back', async () => {
    const state = loopFacts();
    state.chats = [{ id: 'other', title: 'plan', agent: 'claude', state: 'running' }];
    const chat = stepChat({ waiting: waiting([{ question: 'Who pays?', recommend: 'The team' }]) });
    const { again, onStep } = show({ chat, state });
    press(t('studio.one.ask.other'));
    write('Each member');
    sendAll(1);
    const idle = {
      ...state,
      chats: [{ id: 'other', title: 'plan', agent: 'claude' as const, state: 'idle' as const }],
    };
    const asked = {
      ...waiting([{ question: 'Which phones?', recommend: 'Both' }]),
      turn: 'turn-2',
    };
    await act(async () => again({ state: idle, chat: stepChat({ waiting: asked }) }));
    expect(onStep).not.toHaveBeenCalled();
    const box = within(card()).getByRole('textbox') as HTMLTextAreaElement;
    expect(box.value).toBe('Who pays? — Each member');
    // Cancel puts the words away, and the new question asks.
    press(t('admin.common.cancel'));
    expect(heading()).toBe('Which phones?');
  });

  it('kept choices ask nothing', () => {
    show({ chat: stepChat({ chosen: { ...chosen, kept: true } }) });
    expect(screen.queryByText('A teal brand')).toBeNull();
  });
});

describe('a pressed set that half went', () => {
  const chosen = {
    items: [{ choice: 'A teal brand' }, { choice: 'Email sign-in' }],
    at,
    turn: 'turn-1',
  };
  const question = [{ question: 'Who pays for it?', recommend: 'The team' }];
  const change = 'Change “Email sign-in”: Sign-in codes by text';
  const rows = () =>
    within(within(card()).getByRole('list', { name: t('studio.one.decide.list') }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);

  /** Answers the question (when asked), keeps the first choice and changes the second. */
  function answerAll(asked: boolean) {
    if (asked) press('The team');
    press(t('studio.one.decide.keep'));
    press(t('studio.one.chose.change'));
    write('Sign-in codes by text', t('studio.one.reply.change'));
  }
  function fakes(keeps: () => boolean, goes: () => boolean) {
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => keeps());
    actions.keepChosen = keep;
    const onStep = vi.fn(async () => goes());
    return { actions, keep, onStep };
  }
  /** The tries a press gets, each on a newer read, until it says it did not go. */
  async function tryOut(again: (next: Setup) => void, chat: Chat, calls: () => number) {
    const state = loopFacts();
    for (let tries = 0; tries < 2; tries++) {
      const before = calls();
      await act(async () => again({ state: { ...state }, chat }));
      await waitFor(() => expect(calls()).toBe(before + 1));
    }
    expect(await screen.findByText(t('studio.one.failed'))).toBeTruthy();
  }

  it('the keep went and the message did not: the review keeps every answer, and Try again sends every line with no second keep', async () => {
    let goes = false;
    const { actions, keep, onStep } = fakes(
      () => true,
      () => goes,
    );
    const chat = stepChat({ waiting: waiting(question), chosen });
    const { again } = show({ chat, actions, onStep });
    answerAll(true);
    sendAll(3);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    // The chat comes back with the choices kept; the message is tried again and refused.
    const kept = { ...chat, chosen: { ...chosen, kept: true } };
    await tryOut(again, kept, () => onStep.mock.calls.length);
    expect(heading()).toBe(t('studio.one.decide.review'));
    expect(rows()).toEqual([
      'Who pays for it?The teamChange',
      `A teal brand${t('studio.one.decide.kept')}Change`,
      'Email sign-inSign-in codes by textChange',
    ]);
    goes = true;
    sendAll(3);
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(4));
    expect(onStep).toHaveBeenLastCalledWith(
      { page: 'brief', work: 'planning' },
      `Who pays for it? — The team\n${change}`,
      undefined,
      true,
    );
    expect(keep).toHaveBeenCalledOnce();
    expect(await screen.findByText(t('studio.one.done.answered', { count: 3 }))).toBeTruthy();
    expect(sessionStorage.length).toBe(0);
  });

  it('only choices, one changed: the change line still goes after the keep went', async () => {
    let goes = false;
    const { actions, keep, onStep } = fakes(
      () => true,
      () => goes,
    );
    const chat = stepChat({ chosen });
    const { again } = show({ chat, actions, onStep });
    answerAll(false);
    sendAll(2);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    await tryOut(
      again,
      { ...chat, chosen: { ...chosen, kept: true } },
      () => onStep.mock.calls.length,
    );
    expect(rows()).toEqual([
      `A teal brand${t('studio.one.decide.kept')}Change`,
      'Email sign-inSign-in codes by textChange',
    ]);
    goes = true;
    sendAll(2);
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(4));
    expect(onStep).toHaveBeenLastCalledWith(
      { page: 'brief', work: 'planning' },
      change,
      undefined,
      true,
    );
    expect(keep).toHaveBeenCalledOnce();
  });

  it('a reload between the keep and the message sends every line, and keeps nothing twice', async () => {
    const { actions, keep, onStep } = fakes(
      () => true,
      () => false,
    );
    const chat = stepChat({ waiting: waiting(question), chosen });
    const first = show({ chat, actions, onStep });
    answerAll(true);
    sendAll(3);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    first.unmount();
    // The page is drawn again, and the chat now says the choices are kept.
    const goes = vi.fn(async () => true);
    show({ chat: { ...chat, chosen: { ...chosen, kept: true } }, actions, onStep: goes });
    expect(heading()).toBe(t('studio.one.decide.review'));
    expect(rows()).toHaveLength(3);
    sendAll(3);
    await waitFor(() =>
      expect(goes).toHaveBeenCalledExactlyOnceWith(
        { page: 'brief', work: 'planning' },
        `Who pays for it? — The team\n${change}`,
        undefined,
        true,
      ),
    );
    expect(keep).toHaveBeenCalledOnce();
  });

  it('a keep that does not go sends nothing, keeps the answers, and the retry keeps once', async () => {
    let keeps = false;
    const { actions, keep, onStep } = fakes(
      () => keeps,
      () => true,
    );
    const chat = stepChat({ waiting: waiting(question), chosen });
    const { again } = show({ chat, actions, onStep });
    answerAll(true);
    sendAll(3);
    await waitFor(() => expect(keep).toHaveBeenCalledOnce());
    await tryOut(again, chat, () => keep.mock.calls.length);
    expect(onStep).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(3);
    keeps = true;
    sendAll(3);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    expect(keep).toHaveBeenCalledTimes(4);
    expect(onStep).toHaveBeenCalledWith(
      { page: 'brief', work: 'planning' },
      `Who pays for it? — The team\n${change}`,
      undefined,
      true,
    );
  });

  it('a press dropped with its words back leaves nothing on the card to send them twice', async () => {
    let refuse: (went: boolean) => void = () => {};
    const { actions, keep } = fakes(
      () => true,
      () => true,
    );
    const onStep = vi
      .fn<() => Promise<boolean>>()
      .mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)))
      .mockResolvedValue(true);
    const chat = stepChat({ waiting: waiting(question), chosen });
    const { again } = show({ chat, actions, onStep });
    answerAll(true);
    sendAll(3);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    // The keep went; before the message answers, a turn from another tab runs on the chat.
    const kept = { ...chosen, kept: true };
    const mine = { from: 'you' as const, text: 'From another tab', at };
    await act(async () =>
      again({
        chat: stepChat({
          state: 'running',
          waiting: waiting(question),
          chosen: kept,
          messages: [mine],
        }),
      }),
    );
    await act(async () => refuse(false));
    const box = within(card()).getByRole('textbox') as HTMLTextAreaElement;
    expect(box.value).toBe(change);
    expect(sessionStorage.getItem('ape.one.kept.brief-chat')).toBeNull();
    expect(sessionStorage.getItem('ape.one.answers.brief-chat')).toBeNull();
    // The other turn ends; the person sends the box.
    const ended = { from: 'agent' as const, text: 'Done', at, end: { seconds: 5 } };
    await act(async () => again({ chat: stepChat({ chosen: kept, messages: [mine, ended] }) }));
    press(t('studio.one.reply.sendChange'));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(2));
    expect(onStep).toHaveBeenLastCalledWith(
      { page: 'brief', work: 'planning' },
      change,
      undefined,
      true,
    );
    // The card holds no second copy of the change to send.
    expect(screen.queryByText('Email sign-in')).toBeNull();
    expect(keep).toHaveBeenCalledOnce();
  });

  it('two quick presses before the first settles make one keep and one message', async () => {
    const { actions, keep, onStep } = fakes(
      () => true,
      () => true,
    );
    show({ chat: stepChat({ waiting: waiting(question), chosen }), actions, onStep });
    answerAll(true);
    const send = within(card()).getByRole('button', {
      name: t('studio.one.decide.send', { count: 3 }),
    });
    // Both presses land before the card draws again.
    act(() => {
      send.click();
      send.click();
    });
    await waitFor(() => expect(onStep).toHaveBeenCalled());
    await act(async () => {});
    expect(keep).toHaveBeenCalledOnce();
    expect(onStep).toHaveBeenCalledOnce();
  });
});

describe('one flow on the Brief', () => {
  it('asks only in the card: no second list of questions, no Answer in chat or Choose for me', () => {
    const state = loopFacts();
    show({
      state,
      chat: stepChat({
        waiting: waiting([{ question: 'Who pays for it?', recommend: 'The team' }]),
      }),
    });
    expect(within(card()).getByRole('heading', { name: 'Who pays for it?' })).toBeTruthy();
    expect(screen.getAllByText('Who pays for it?')).toHaveLength(1);
    expect(screen.queryByText(/Questions from/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Answer in chat/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Choose for me/ })).toBeNull();
  });
});

describe('while the agent works', () => {
  it('queues what is pressed as a Next line with Cancel, and sends it when the turn ends', async () => {
    const chosen = { items: [{ choice: 'A teal brand' }], at, turn: 'turn-1' };
    const running = stepChat({
      state: 'running',
      chosen,
      messages: [{ from: 'you', text: 'Write the brief', at }],
    });
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => true);
    actions.keepChosen = keep;
    const { again } = show({ chat: running, actions });
    expect(screen.getByRole('region', { name: 'Claude Code is working' })).toBeTruthy();
    press(t('studio.one.decide.keep'));
    sendAll(1);
    const what = t('studio.one.next.keep', { count: 1 });
    expect(
      screen.getByRole('button', { name: t('studio.one.next.cancel', { what }) }),
    ).toBeTruthy();
    expect(keep).not.toHaveBeenCalled();
    // Cancel takes it out of the line; pressing again queues it again.
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.next.cancel', { what }) }));
    expect(screen.queryByText(what)).toBeNull();
    // The answer is still there: the card opens on its review.
    expect(screen.getByText('A teal brand')).toBeTruthy();
    sendAll(1);
    expect(screen.getByText(what)).toBeTruthy();
    const ended = {
      ...running,
      state: 'idle' as const,
      messages: [
        ...running.messages,
        { from: 'agent' as const, text: 'Written', at, end: { seconds: 20 } },
      ],
    };
    await act(async () => again({ chat: ended }));
    await waitFor(() => expect(keep).toHaveBeenCalledWith('brief-chat', 'turn-1'));
    expect(await screen.findByText(t('studio.one.done.kept', { count: 1 }))).toBeTruthy();
  });

  it('another chat on the same tree holds what is pressed, and a busy answer is tried again', async () => {
    const state = loopFacts();
    state.chats = [{ id: 'plan-chat', title: 'plan', agent: 'claude', state: 'running' }];
    const onStep = vi.fn(async () => false).mockResolvedValueOnce(false);
    const chat = stepChat({ waiting: waiting([{ question: 'Who pays?', recommend: 'The team' }]) });
    const { again } = show({ chat, state, onStep });
    press('The team');
    sendAll(1);
    const what = t('studio.one.next.answers', { count: 1 });
    expect(screen.getByText(what)).toBeTruthy();
    expect(onStep).not.toHaveBeenCalled();
    // The other chat ends; the first try is refused as busy, so the answer stays in the line.
    const idle = {
      ...state,
      chats: [{ ...state.chats[0], state: 'idle' as const }],
    } as StudioState;
    await act(async () => again({ state: idle }));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(what)).toBeTruthy();
    onStep.mockResolvedValue(true);
    // A newer read tries it again.
    await act(async () => again({ state: { ...idle } }));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(t('studio.one.done.answered', { count: 1 }))).toBeTruthy();
  });
});

describe('the step itself', () => {
  it('asks you to read the brief, with the step’s Next and Change something', async () => {
    const { onStep } = show({});
    expect(within(card()).getByText(t('studio.one.read.brief'))).toBeTruthy();
    expect(
      within(card()).getByRole('button', { name: /Looks right\. Make the plan/ }),
    ).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.read.change') }));
    fireEvent.change(within(card()).getByRole('textbox'), { target: { value: 'Shorter, please' } });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.sendChange') }));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'Shorter, please',
        undefined,
        true,
      ),
    );
    // The brief stays below the card.
    expect(screen.getByRole('heading', { name: t('studio.one.doc.brief') })).toBeTruthy();
  });
});

describe('the card follows the step that shows', () => {
  it('never sends an answer queued on the Brief to the Plan’s chat', async () => {
    const state = loopFacts();
    state.chats = [{ id: 'other', title: 'journeys', agent: 'claude', state: 'running' }];
    const chat = stepChat({ waiting: waiting([{ question: 'Who pays?', recommend: 'The team' }]) });
    const { again, onStep } = show({ chat, state });
    press('The team');
    sendAll(1);
    expect(screen.getByText(t('studio.one.next.answers', { count: 1 }))).toBeTruthy();
    const idle = {
      ...state,
      chats: [{ id: 'other', title: 'journeys', agent: 'claude' as const, state: 'idle' as const }],
    };
    await act(async () => again({ page: 'plan', state: idle, chat: { ...chat, page: 'plan' } }));
    await act(async () =>
      again({ page: 'plan', state: { ...idle }, chat: { ...chat, page: 'plan' } }),
    );
    expect(onStep).not.toHaveBeenCalled();
    expect(screen.queryByText(t('studio.one.next.answers', { count: 1 }))).toBeNull();
  });

  it('names the agent the step runs on: planning on Codex says Codex', () => {
    const state = loopFacts();
    if (!state.agents.file) throw new Error('fixture');
    state.agents.file.work = { ...state.agents.file.work, planning: 'codex' };
    show({
      state,
      chat: stepChat({ agent: 'codex', waiting: waiting([{ question: 'Who pays?' }]) }),
    });
    expect(within(card()).getByText('Codex asks')).toBeTruthy();
  });
});

describe('when a press does not go', () => {
  it('tries a reply three times, each on a newer read, then says so and puts the words back', async () => {
    const onStep = vi.fn(async () => false);
    const state = loopFacts();
    const { again } = show({ state, onStep });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.read.change') }));
    fireEvent.change(within(card()).getByRole('textbox'), { target: { value: 'Shorter, please' } });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.sendChange') }));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(1));
    for (const tries of [2, 3]) {
      await act(async () => again({ state: { ...state } }));
      await waitFor(() => expect(onStep).toHaveBeenCalledTimes(tries));
    }
    expect(await screen.findByText(t('studio.one.failed'))).toBeTruthy();
    const box = within(card()).getByRole('textbox') as HTMLTextAreaElement;
    expect(box.value).toBe('Shorter, please');
    await act(async () => again({ state: { ...state } }));
    expect(onStep).toHaveBeenCalledTimes(3);
  });
});

const findings = ['Name who pays.', 'Add the failure path.'];
function fixFake(take: true | string = true) {
  const review: FreshReview = {
    state: 'done',
    agent: 'claude',
    at,
    seconds: 9,
    findings: findings.map((text, i) => ({ id: `f-${i}`, text })),
  };
  const actions = studioActions(vi.fn(async () => undefined));
  const answers = vi.fn(async (_s: string, _i: readonly string[], answer: 'take' | 'leave') =>
    answer === 'take' ? take : true,
  );
  actions.fresh = {
    read: vi.fn(async () => ({ review })),
    answers,
    again: vi.fn(async (): Promise<true | string> => 'The step’s chat is working.'),
    setting: vi.fn(),
  };
  return { actions, answers };
}
const fixText = `${t('studio.one.look.message', { count: 2 })}\n- ${findings[0]}\n- ${findings[1]}`;
const ended = (chat: Chat, failed?: boolean): Chat => ({
  ...chat,
  state: 'idle',
  messages: [
    { from: 'you', text: fixText, at },
    { from: 'agent', text: 'Done', at, end: { seconds: 34, ...(failed ? { failed: true } : {}) } },
  ],
});

describe('a fix in the step’s chat', () => {
  it('folds to “Fixed 2 things · 34 s” once its turn ends', async () => {
    const { actions } = fixFake();
    const chat = stepChat();
    const { again, onStep } = show({ chat, actions });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith({ page: 'brief', work: 'planning' }, fixText, true, true),
    );
    await act(async () => again({ chat: ended(chat) }));
    expect(
      await screen.findByText(t('studio.one.done.fixedTime', { count: 2, seconds: 34 })),
    ).toBeTruthy();
  });

  it('a failed fix says so, and Try again sends the same fix', async () => {
    const { actions } = fixFake();
    const chat = stepChat();
    const { again, onStep } = show({ chat, actions });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    await act(async () => again({ chat: ended(chat, true) }));
    expect(await screen.findByText(t('studio.one.done.unfixed', { count: 2 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('admin.common.retry') }));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(2));
    expect(onStep).toHaveBeenLastCalledWith(
      { page: 'brief', work: 'planning' },
      fixText,
      true,
      true,
    );
    expect(screen.queryByText(t('studio.one.done.unfixed', { count: 2 }))).toBeNull();
  });

  it('a refused take says the refusal and keeps the findings on the card; Look again says its refusal', async () => {
    const { actions } = fixFake('Those findings changed.');
    const chat = stepChat();
    const { again } = show({ chat, actions });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    expect(await screen.findByText('Those findings changed.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: findings[0] })).toBeTruthy();
    await act(async () => again({ chat: ended(chat) }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.one.look.again') }));
    expect(await screen.findByText('The step’s chat is working.')).toBeTruthy();
  });
});

describe('what came back, and what was replaced', () => {
  it('a reply put back in the box goes again unchanged', async () => {
    const onStep = vi.fn(async () => false);
    const state = loopFacts();
    const { again } = show({ state, onStep });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.read.change') }));
    fireEvent.change(within(card()).getByRole('textbox'), { target: { value: 'Shorter, please' } });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.sendChange') }));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(1));
    for (const tries of [2, 3]) {
      await act(async () => again({ state: { ...state } }));
      await waitFor(() => expect(onStep).toHaveBeenCalledTimes(tries));
    }
    await screen.findByText(t('studio.one.failed'));
    onStep.mockResolvedValue(true);
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.sendChange') }));
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(4));
    expect(onStep).toHaveBeenLastCalledWith(
      { page: 'brief', work: 'planning' },
      'Shorter, please',
      undefined,
      true,
    );
  });

  it('drops queued answers once new questions replace them, and asks the new ones', async () => {
    const state = loopFacts();
    state.chats = [{ id: 'other', title: 'plan', agent: 'claude', state: 'running' }];
    const chat = stepChat({ waiting: waiting([{ question: 'Who pays?', recommend: 'The team' }]) });
    const { again, onStep } = show({ chat, state });
    press('The team');
    sendAll(1);
    expect(screen.getByText(t('studio.one.next.answers', { count: 1 }))).toBeTruthy();
    const idle = {
      ...state,
      chats: [{ id: 'other', title: 'plan', agent: 'claude' as const, state: 'idle' as const }],
    };
    const asked = {
      ...waiting([{ question: 'Which phones?', recommend: 'Both' }]),
      turn: 'turn-2',
    };
    const replaced = stepChat({ waiting: asked });
    await act(async () => again({ state: idle, chat: replaced }));
    await act(async () => again({ state: { ...idle }, chat: replaced }));
    expect(onStep).not.toHaveBeenCalled();
    expect(within(card()).getByRole('button', { name: 'Both' })).toBeTruthy();
    expect(screen.queryByText(t('studio.one.done.answered', { count: 1 }))).toBeNull();
  });

  it('counts only what is left on the step: the decisions are one part', async () => {
    const chosen = { items: [{ choice: 'A teal brand' }], at, turn: 'turn-1' };
    const chat = stepChat({
      chosen,
      waiting: waiting([{ question: 'Who pays?', recommend: 'Us' }]),
    });
    show({ chat });
    const parts = t('studio.one.count.label', { n: 1, total: 2 });
    // One counter at a time: while a decision says "1 of 2", the step's parts say nothing.
    expect(within(card()).getByText('Claude Code asks · 1 of 2')).toBeTruthy();
    expect(within(card()).queryByText(parts)).toBeNull();
    expect(card().textContent).not.toContain(parts);
    press('Us');
    expect(within(card()).queryByText(parts)).toBeNull();
    press(t('studio.one.decide.keep'));
    // The review has no counter of its own: the step's parts show.
    expect(heading()).toBe(t('studio.one.decide.review'));
    expect(within(card()).getByText(parts)).toBeTruthy();
    expect(within(card()).getByText(t('studio.one.count', { n: 1, total: 2 }))).toBeTruthy();
    // Back to a decision: its counter again, alone.
    press(t('studio.one.decide.back'));
    expect(within(card()).getByText('Claude Code chose this for you · 2 of 2')).toBeTruthy();
    expect(within(card()).queryByText(parts)).toBeNull();
    press(t('studio.one.decide.keep'));
    sendAll(2);
    // Only the step is left: one part alone draws no count.
    await waitFor(() =>
      expect(screen.queryByText(t('studio.one.count', { n: 1, total: 2 }))).toBeNull(),
    );
  });
});

describe('a fix that fails, and what it leaves', () => {
  it('a fix turn that fails before it starts folds as not fixed, and the card stops working', async () => {
    const { actions } = fixFake();
    const chat = stepChat();
    const { again, onStep } = show({ chat, actions });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    const failed: Chat = {
      ...chat,
      state: 'failed',
      messages: [{ from: 'you', text: fixText, at }],
    };
    await act(async () => again({ chat: failed }));
    expect(await screen.findByText(t('studio.one.done.unfixed', { count: 2 }))).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Claude Code is working' })).toBeNull();
  });

  it('a Try again cancelled from its Next line, or that never goes, keeps its line', async () => {
    const { actions } = fixFake();
    const chat = stepChat();
    const state = loopFacts();
    const { again, onStep } = show({ chat, actions, state });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    const unfixed = t('studio.one.done.unfixed', { count: 2 });
    await act(async () => again({ chat: ended(chat, true) }));
    await screen.findByText(unfixed);
    // Another chat holds the tree: Try again waits as a Next line, and Cancel gives the line back.
    const held = {
      ...state,
      chats: [{ id: 'other', title: 'plan', agent: 'claude' as const, state: 'running' as const }],
    };
    await act(async () => again({ chat: ended(chat, true), state: held }));
    fireEvent.click(screen.getByRole('button', { name: t('admin.common.retry') }));
    expect(screen.queryByText(unfixed)).toBeNull();
    const what = t('studio.one.next.fix', { count: 2 });
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.next.cancel', { what }) }));
    expect(screen.getByText(unfixed)).toBeTruthy();
    // Three tries that do not go give the line back too.
    vi.mocked(onStep).mockResolvedValue(false);
    fireEvent.click(screen.getByRole('button', { name: t('admin.common.retry') }));
    const idle = {
      ...state,
      chats: [{ id: 'other', title: 'plan', agent: 'claude' as const, state: 'idle' as const }],
    };
    for (const tries of [2, 3, 4]) {
      await act(async () => again({ chat: ended(chat, true), state: { ...idle } }));
      await waitFor(() => expect(onStep).toHaveBeenCalledTimes(tries));
    }
    expect(await screen.findByText(unfixed)).toBeTruthy();
    expect(screen.getByRole('button', { name: t('admin.common.retry') })).toBeTruthy();
  });

  it('Look again goes once: it is gone while asked, then the review is read', async () => {
    const { actions } = fixFake();
    let answer: (said: true | string) => void = () => {};
    const look = vi.fn(() => new Promise<true | string>((resolve) => (answer = resolve)));
    if (!actions.fresh) throw new Error('fixture');
    actions.fresh.again = look;
    const chat = stepChat();
    const { again } = show({ chat, actions });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    await act(async () => again({ chat: ended(chat) }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.one.look.again') }));
    expect(screen.queryByRole('button', { name: t('studio.one.look.again') })).toBeNull();
    await act(async () => answer(true));
    expect(look).toHaveBeenCalledOnce();
  });

  it('a take refused because a newer second look replaced the findings is dropped quietly', async () => {
    const { actions } = fixFake('Chat not found.');
    if (!actions.fresh) throw new Error('fixture');
    const read = vi.mocked(actions.fresh.read);
    const chat = stepChat();
    const { onStep } = show({ chat, actions });
    const newer: FreshReview = {
      state: 'done',
      agent: 'claude',
      at: '2026-11-03T12:05:00.000Z',
      seconds: 7,
      findings: [{ id: 'g-0', text: 'Say the price.' }],
    };
    const fix = await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) });
    read.mockResolvedValue({ review: newer });
    fireEvent.click(fix);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    expect(await screen.findByRole('checkbox', { name: 'Say the price.' })).toBeTruthy();
    expect(screen.queryByText('Chat not found.')).toBeNull();
  });

  it('a take’s refusal shows on its own second look only, never on a question', async () => {
    const { actions } = fixFake('Those findings changed.');
    const chat = stepChat();
    const { again } = show({ chat, actions });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    );
    expect(await screen.findByText('Those findings changed.')).toBeTruthy();
    const asked = {
      ...ended(chat),
      waiting: waiting([{ question: 'Who pays?', recommend: 'Us' }]),
    };
    await act(async () => again({ chat: asked }));
    expect(await within(card()).findByRole('button', { name: 'Us' })).toBeTruthy();
    expect(screen.queryByText('Those findings changed.')).toBeNull();
  });
});

describe('a second look Autopilot sent to the step', () => {
  const sent: FreshReview = {
    state: 'done',
    agent: 'claude',
    at,
    seconds: 9,
    findings: findings.map((text, i) => ({ id: `f-${i}`, text, answer: 'taken' as const })),
    auto: { at },
  };
  const autoLine = t('studio.one.done.auto', { count: 2, agent: 'Claude Code' });

  it('shows one done line, no Fix or Not now, and the count leaves it out', async () => {
    const { actions } = fixFake();
    if (!actions.fresh) throw new Error('fixture');
    vi.mocked(actions.fresh.read).mockResolvedValue({ review: sent });
    const chat = stepChat({ waiting: waiting([{ question: 'Who pays?', recommend: 'Us' }]) });
    show({ chat, actions });
    expect(await screen.findByText(autoLine)).toBeTruthy();
    expect(autoLine).toBe('Autopilot sent 2 things from the second look to Claude Code');
    expect(
      screen.queryByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    ).toBeNull();
    expect(screen.queryByRole('checkbox', { name: findings[0] })).toBeNull();
    // The decisions are one part, the step the other; the second look Autopilot sent is none.
    expect(within(card()).getByText(t('studio.one.count', { n: 1, total: 2 }))).toBeTruthy();
  });

  it('a Fix refused because Autopilot already took the findings is dropped quietly', async () => {
    const { actions } = fixFake('Autopilot already sent these to the step.');
    if (!actions.fresh) throw new Error('fixture');
    const read = vi.mocked(actions.fresh.read);
    const { onStep } = show({ chat: stepChat(), actions });
    const fix = await screen.findByRole('button', { name: t('studio.one.look.fix', { count: 2 }) });
    read.mockResolvedValue({ review: sent });
    fireEvent.click(fix);
    await waitFor(() => expect(onStep).toHaveBeenCalledOnce());
    expect(await screen.findByText(autoLine)).toBeTruthy();
    expect(screen.queryByText('Autopilot already sent these to the step.')).toBeNull();
    expect(screen.queryByText(t('studio.one.failed'))).toBeNull();
    expect(screen.queryByRole('checkbox', { name: findings[0] })).toBeNull();
  });
  it('with Autopilot’s mark, a finding not taken still asks nothing', async () => {
    const { actions } = fixFake();
    if (!actions.fresh) throw new Error('fixture');
    const [first, second] = sent.findings;
    const partly = { ...sent, findings: [first, { ...second, answer: undefined }] };
    vi.mocked(actions.fresh.read).mockResolvedValue({ review: partly as FreshReview });
    show({ chat: stepChat(), actions });
    expect(
      await screen.findByText(t('studio.one.done.auto', { count: 1, agent: 'Claude Code' })),
    ).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: findings[1] })).toBeNull();
    expect(screen.queryByRole('button', { name: t('studio.one.look.later') })).toBeNull();
  });

  const notNow = async (refusal: string, after: FreshReview) => {
    const { actions } = fixFake();
    if (!actions.fresh) throw new Error('fixture');
    const read = vi.mocked(actions.fresh.read);
    vi.mocked(actions.fresh.answers).mockResolvedValue(refusal);
    show({ chat: stepChat(), actions });
    const later = await screen.findByRole('button', { name: t('studio.one.look.later') });
    read.mockResolvedValue({ review: after });
    fireEvent.click(later);
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1));
  };

  it('a Not now refused because Autopilot already took the findings shows no error', async () => {
    await notNow('Autopilot already sent these to the step.', sent);
    expect(await screen.findByText(autoLine)).toBeTruthy();
    expect(screen.queryByText('Autopilot already sent these to the step.')).toBeNull();
    expect(screen.queryByText(t('studio.one.done.skipped', { count: 2 }))).toBeNull();
  });

  it('a Not now refused for another reason still says why', async () => {
    const open: FreshReview = {
      ...sent,
      findings: sent.findings.map(({ id, text }) => ({ id, text })),
    };
    const { auto: _, ...plain } = open;
    await notNow('The step’s chat is working.', plain);
    expect(await screen.findByText('The step’s chat is working.')).toBeTruthy();
  });
});
