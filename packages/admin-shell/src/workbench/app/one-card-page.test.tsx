import type { Chat, FreshReview, NewChat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { type StudioActions, studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { at, LoopLocale, loopFacts } from './test/loop-fixture.tsx';

afterEach(cleanup);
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

const waiting = (questions: { question: string; recommend?: string }[]) => ({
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

const card = () => screen.getByRole('region', { name: t('studio.one.turn') });

describe('the agent’s questions, one per card', () => {
  it('collects the answers to one set and sends them as one message', async () => {
    const chat = stepChat({
      waiting: waiting([
        { question: 'Who pays for it?', recommend: 'The team' },
        { question: 'Which phones?', recommend: 'Both' },
      ]),
    });
    const { onStep } = show({ chat });
    expect(within(card()).getByText('Claude Code asks · Question 1 of 2')).toBeTruthy();
    expect(within(card()).getByRole('heading', { name: 'Who pays for it?' })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: 'The team' }));
    // The first answer waits for the second: nothing goes yet.
    expect(onStep).not.toHaveBeenCalled();
    expect(within(card()).getByRole('heading', { name: 'Which phones?' })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.ask.other') }));
    fireEvent.change(within(card()).getByRole('textbox', { name: t('studio.one.reply.label') }), {
      target: { value: 'Only iPhone' },
    });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.send') }));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'Who pays for it? — The team\nWhich phones? — Only iPhone',
        undefined,
        true,
      ),
    );
    expect(onStep).toHaveBeenCalledOnce();
    expect(await screen.findByText(t('studio.one.done.answered', { count: 2 }))).toBeTruthy();
    // The planning page never shows the old banner over the card.
    expect(screen.queryByText(/is waiting for you/i)).toBeNull();
  });

  it('with no recommendation, answering in your own words is the primary and sends at once', async () => {
    const chat = stepChat({ waiting: { question: 'What is it called?', at, turn: 'turn-0' } });
    const { onStep } = show({ chat });
    expect(within(card()).getByText('Claude Code asks')).toBeTruthy();
    expect(within(card()).queryByText(/Question 1 of/)).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.ask.other') }));
    fireEvent.change(within(card()).getByRole('textbox'), { target: { value: 'Jot' } });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.send') }));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'What is it called? — Jot',
        undefined,
        true,
      ),
    );
  });
});

describe('the choices made for you', () => {
  const chosen = { items: ['A teal brand', 'Email sign-in'], at, turn: 'turn-1' };

  it('Keep them keeps the chat’s choices and folds to one line', async () => {
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => true);
    actions.keepChosen = keep;
    show({ chat: stepChat({ chosen }), actions });
    expect(
      within(card()).getByText(t('studio.one.chose.title', { agent: 'Claude Code', count: 2 })),
    ).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.chose.keep') }));
    await waitFor(() => expect(keep).toHaveBeenCalledWith('brief-chat', 'turn-1'));
    expect(await screen.findByText(t('studio.one.done.kept', { count: 2 }))).toBeTruthy();
    expect(screen.queryByText('A teal brand')).toBeNull();
  });

  it('Change opens the reply box with that choice named, and sends it to the step’s chat', async () => {
    const { onStep } = show({ chat: stepChat({ chosen }) });
    fireEvent.click(screen.getByRole('button', { name: 'Change: Email sign-in' }));
    const box = within(card()).getByRole('textbox', { name: t('studio.one.reply.change') });
    expect((box as HTMLTextAreaElement).value).toBe('About “Email sign-in”: ');
    fireEvent.change(box, { target: { value: 'About “Email sign-in”: use codes' } });
    fireEvent.click(within(card()).getByRole('button', { name: t('studio.one.reply.sendChange') }));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'brief', work: 'planning' },
        'About “Email sign-in”: use codes',
        undefined,
        true,
      ),
    );
  });

  it('a list replaced while Keep waited shows the new list, with no error', async () => {
    const running = stepChat({
      state: 'running',
      chosen,
      messages: [{ from: 'you', text: 'Change the sign-in', at }],
    });
    const actions = studioActions(vi.fn(async () => undefined));
    const keep = vi.fn(async () => false);
    actions.keepChosen = keep;
    const { again } = show({ chat: running, actions });
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.chose.keep') }));
    // The turn ends having listed again the choices that still stand.
    const replaced = {
      ...running,
      state: 'idle' as const,
      chosen: { items: ['A teal brand', 'Sign-in codes'], at, turn: 'turn-2' },
      messages: [
        ...running.messages,
        { from: 'agent' as const, text: 'Changed', at, end: { seconds: 8 } },
      ],
    };
    await act(async () => again({ chat: replaced }));
    expect(await screen.findByText('Sign-in codes')).toBeTruthy();
    expect(keep).not.toHaveBeenCalled();
    expect(screen.queryByText(t('studio.one.failed'))).toBeNull();
    expect(screen.queryByText(t('studio.one.next.keep', { count: 2 }))).toBeNull();
  });

  it('kept choices ask nothing', () => {
    show({ chat: stepChat({ chosen: { ...chosen, kept: true } }) });
    expect(screen.queryByText('A teal brand')).toBeNull();
  });
});

describe('while the agent works', () => {
  it('queues what is pressed as a Next line with Cancel, and sends it when the turn ends', async () => {
    const chosen = { items: ['A teal brand'], at, turn: 'turn-1' };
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
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.chose.keep') }));
    const what = t('studio.one.next.keep', { count: 1 });
    expect(
      screen.getByRole('button', { name: t('studio.one.next.cancel', { what }) }),
    ).toBeTruthy();
    expect(keep).not.toHaveBeenCalled();
    // Cancel takes it out of the line; pressing again queues it again.
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.next.cancel', { what }) }));
    expect(screen.queryByText(what)).toBeNull();
    expect(screen.getByText('A teal brand')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.chose.keep') }));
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
    fireEvent.click(within(card()).getByRole('button', { name: 'The team' }));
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
    fireEvent.click(within(card()).getByRole('button', { name: 'The team' }));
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
    fireEvent.click(within(card()).getByRole('button', { name: 'The team' }));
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

  it('counts only what is left on the step', async () => {
    const chosen = { items: ['A teal brand'], at, turn: 'turn-1' };
    const chat = stepChat({
      chosen,
      waiting: waiting([{ question: 'Who pays?', recommend: 'Us' }]),
    });
    show({ chat });
    expect(within(card()).getByText(t('studio.one.count', { n: 1, total: 3 }))).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: 'Us' }));
    expect(
      await screen.findByText(t('studio.one.count', { n: 1, total: 2 }), { selector: 'span' }),
    ).toBeTruthy();
    expect(screen.queryByText(t('studio.one.count', { n: 2, total: 3 }))).toBeNull();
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
    const chosen = { items: ['A teal brand'], at, turn: 'turn-1' };
    const chat = stepChat({
      chosen,
      waiting: waiting([{ question: 'Who pays?', recommend: 'Us' }]),
    });
    show({ chat, actions });
    expect(await screen.findByText(autoLine)).toBeTruthy();
    expect(autoLine).toBe('Autopilot sent 2 things from the second look to Claude Code');
    expect(
      screen.queryByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }),
    ).toBeNull();
    expect(screen.queryByRole('checkbox', { name: findings[0] })).toBeNull();
    expect(within(card()).getByText(t('studio.one.count', { n: 1, total: 3 }))).toBeTruthy();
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
