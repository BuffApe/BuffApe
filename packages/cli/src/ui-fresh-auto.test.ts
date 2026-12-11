// On Autopilot the studio fixes a second look's findings itself, in one turn of the step's chat,
// and a step gets one look. Fake agents and a fake chat engine only: never a live CLI.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import type { FixChats } from './commands/ui/chat/fresh-auto.ts';
import { freshRoutes } from './commands/ui/chat/fresh-routes.ts';
import type { TurnPerson } from './commands/ui/chat/person.ts';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { workingTree } from './commands/ui/chat/worktree.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { clearProducts, product, put } from './test/autopilot-fixture.ts';
import { answer, fakeAgent, planningChat } from './test/fresh-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
afterAll(clearProducts);
afterEach(() => vi.unstubAllEnvs());

const person = {
  identity: {
    viewer: { name: 'Owner', email: 'owner@example.test', role: 'Owner', rights: 'all' },
  },
  hosted: true,
} as unknown as TurnPerson;
const two = JSON.stringify({ findings: ['The brief misses its read-back.', 'Name the roles.'] });
const MESSAGE = [
  'Fix these 2 things from the second look:',
  '- The brief misses its read-back.',
  '- Name the roles.',
].join('\n');

function setup(level = 'auto') {
  vi.stubEnv('LC_ALL', 'en');
  const root = product(level);
  const { start, launches } = fakeAgent();
  const fresh = new FreshLooks(root, start, vi.fn());
  const chat = planningChat();
  const list = [chat];
  const chats = {
    all: () => list,
    active: new Map<string, { chat: { id: string } }>(),
    store: { saveRetry: vi.fn() },
    send: vi.fn<FixChats['send']>(async () => true),
  };
  fresh.connect(chats);
  return { root, fresh, chat, chats, launches, list };
}

/** A planning turn of the step ends, by the given person, and its look answers. */
async function turnAndLook(s: ReturnType<typeof setup>, who: { person?: TurnPerson } = { person }) {
  s.fresh.afterTurn(s.chat, 1, undefined, false, who);
  await answer(s.launches.at(-1), two);
}

describe('the second look on Autopilot', () => {
  it('sends every finding to the step’s chat in one fix turn, marks them taken and records when', async () => {
    const s = setup();
    await turnAndLook(s);
    expect(s.chats.send).toHaveBeenCalledOnce();
    const [id, text, attachments, contained, sent] = s.chats.send.mock.calls[0] ?? [];
    expect([id, text, attachments, contained]).toEqual(['chat-1', MESSAGE, [], false]);
    // A fix turn starts no new look, and acts for the person whose turn started this one.
    expect(sent).toMatchObject({ fromFresh: true, identity: person.identity, hosted: true });
    const review = s.fresh.read('journeys').review;
    expect(review?.findings.map((f) => f.answer)).toEqual(['taken', 'taken']);
    expect(review?.auto?.at).toEqual(expect.any(String));
  });

  it('waits for a busy chat and sends when its running turn ends', async () => {
    const s = setup();
    s.chat.state = 'running';
    await turnAndLook(s);
    expect(s.chats.send).not.toHaveBeenCalled();
    expect(s.fresh.read('journeys').review?.auto).toBeUndefined();
    s.chat.state = 'idle';
    s.fresh.ended(s.chat.id);
    await vi.waitFor(() => expect(s.chats.send).toHaveBeenCalledOnce());
    expect(s.chats.send.mock.calls[0]?.[1]).toBe(MESSAGE);
  });

  it('leaves the findings for the person below Autopilot', async () => {
    const s = setup('guide');
    await turnAndLook(s);
    expect(s.chats.send).not.toHaveBeenCalled();
    expect(s.fresh.read('journeys').review?.findings.map((f) => f.answer)).toEqual([
      undefined,
      undefined,
    ]);
    expect(s.chat.messages.some((m) => m.text.includes('Autopilot'))).toBe(false);
  });

  it('leaves them, and says why, with no person to act for', async () => {
    const s = setup();
    await turnAndLook(s, {});
    expect(s.chats.send).not.toHaveBeenCalled();
    expect(s.fresh.read('journeys').review?.auto).toBeUndefined();
    expect(s.chat.messages.at(-1)?.text).toBe(
      'Autopilot left the second look’s findings for you: the person for this turn is unknown.',
    );
  });

  it('gives a step one look: a later Autopilot turn starts none, and the fix turn starts none', async () => {
    const s = setup();
    await turnAndLook(s);
    expect(s.launches).toHaveLength(1);
    s.fresh.afterTurn(s.chat, 1, undefined, true, { person });
    s.fresh.afterTurn(s.chat, 1, undefined, false, { person });
    expect(s.launches).toHaveLength(1);
    expect(s.chats.send).toHaveBeenCalledOnce();
  });

  it('sends findings still open from before Autopilot instead of starting a look', async () => {
    const s = setup();
    const at = new Date().toISOString();
    s.fresh.store.saveReview('journeys', {
      agent: 'claude',
      at,
      state: 'done',
      findings: [
        { id: 'a', text: 'Already fixed.', answer: 'taken' },
        { id: 'b', text: 'Name the roles.' },
      ],
    });
    s.fresh.afterTurn(s.chat, 1, undefined, false, { person });
    expect(s.launches).toHaveLength(0);
    expect(s.chats.send.mock.calls[0]?.[1]).toBe(
      'Fix this thing from the second look:\n- Name the roles.',
    );
    expect(s.fresh.read('journeys').review?.findings.map((f) => f.answer)).toEqual([
      'taken',
      'taken',
    ]);
  });

  it('sends findings left open once the turn that found them lets go of its chat', async () => {
    const s = setup();
    s.fresh.store.saveReview('journeys', {
      agent: 'claude',
      at: new Date().toISOString(),
      state: 'done',
      findings: [{ id: 'b', text: 'Name the roles.' }],
    });
    const run = {
      chat: s.chat,
      tree: 'loop',
      launched: true,
      startedAt: Date.now(),
      firstMessage: 1,
      stopped: false,
      person,
      fresh: s.fresh,
    } as unknown as Active;
    // The engine still holds the turn while it records its end, and lets go right after.
    s.chats.active.set(run.tree, run);
    recordTurnEnd(run, false);
    s.chats.active.delete(run.tree);
    expect(s.chats.send).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(s.chats.send).toHaveBeenCalledOnce());
    expect(s.launches).toHaveLength(0);
  });

  it('sends the findings of Look again on Autopilot', async () => {
    const s = setup();
    expect(s.fresh.lookAgain('journeys', {}, { person })).toBe('started');
    await answer(s.launches[0], two);
    expect(s.chats.send.mock.calls[0]?.[1]).toBe(MESSAGE);
  });

  it('refuses a person’s answer to findings Autopilot already took', async () => {
    const s = setup();
    await turnAndLook(s);
    const ids = s.fresh.read('journeys').review?.findings.map((f) => f.id) ?? [];
    const routes = freshRoutes(s.fresh, s.root);
    for (const [path, body] of [
      ['/api/fresh/:step/answers', { ids, answer: 'take' }],
      ['/api/fresh/:step/answer', { id: ids[0], answer: 'take' }],
    ] as const) {
      const route = routes.find((r) => r.path === path);
      expect(
        await route?.handle({
          params: { step: 'journeys' },
          body: async () => body,
        } as unknown as UiRequest),
      ).toEqual({
        status: 409,
        body: { error: 'Autopilot already sent these findings to the step’s chat.' },
      });
    }
    expect(s.chats.send).toHaveBeenCalledOnce();
  });
});

describe('a chat the fix could not start', () => {
  it('keeps the findings open when the send is refused as busy, and sends after that turn', async () => {
    const s = setup();
    s.chats.send.mockResolvedValueOnce(false);
    await turnAndLook(s);
    await vi.waitFor(() => expect(s.fresh.read('journeys').review?.auto).toBeUndefined());
    s.fresh.ended(s.chat.id);
    await vi.waitFor(() => expect(s.chats.send).toHaveBeenCalledTimes(2));
    expect(s.fresh.read('journeys').review?.auto).toBeDefined();
  });
});

describe('the auto fix’s edges', () => {
  it('waits while another planning chat runs in the product’s folder, and sends when it ends', async () => {
    const s = setup();
    const other = { ...planningChat(), id: 'chat-j', page: 'brief', title: 'brief' };
    s.list.push(other);
    // The Journeys look ends while a Brief turn holds the product folder they share.
    s.chats.active.set(workingTree(s.root, other), { chat: { id: 'chat-j' } });
    await turnAndLook(s);
    expect(s.chats.send).not.toHaveBeenCalled();
    s.chats.active.clear();
    s.fresh.ended('chat-j');
    await vi.waitFor(() => expect(s.chats.send).toHaveBeenCalledOnce());
    expect(s.chats.send.mock.calls[0]?.[0]).toBe('chat-1');
  });

  it('gives the findings back, and says so, when the fix turn fails before it runs', async () => {
    const s = setup();
    s.chats.send.mockImplementationOnce(async (id) => {
      // The engine's own failure path: no agent, say; the turn never launched.
      const run = {
        chat: s.chat,
        tree: s.root,
        launched: false,
        firstMessage: s.chat.messages.length,
        stopped: false,
        fromFresh: true,
        fresh: s.fresh,
      } as unknown as Active;
      expect(id).toBe('chat-1');
      recordTurnEnd(run, true);
      return true;
    });
    await turnAndLook(s);
    await vi.waitFor(() => expect(s.fresh.read('journeys').review?.auto).toBeUndefined());
    expect(s.fresh.read('journeys').review?.findings.map((f) => f.answer)).toEqual([
      undefined,
      undefined,
    ]);
    expect(s.chat.messages.at(-1)?.text).toBe(
      'Autopilot’s fix for the second look didn’t finish, so its findings wait for you.',
    );
  });

  it('keeps them taken when the fix turn ran and then failed', async () => {
    const s = setup();
    await turnAndLook(s);
    s.fresh.ended('chat-1', { fromFresh: true, idle: false });
    expect(s.fresh.read('journeys').review?.auto).toBeDefined();
  });

  it('says the level is no longer Autopilot when it was lowered before a deferred send', async () => {
    const s = setup();
    s.chat.state = 'running';
    await turnAndLook(s);
    put(s.root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
    s.chat.state = 'idle';
    s.fresh.ended(s.chat.id);
    await vi.waitFor(() =>
      expect(s.chat.messages.at(-1)?.text).toBe(
        'Autopilot left the second look’s findings for you: the level is no longer Autopilot.',
      ),
    );
    expect(s.chats.send).not.toHaveBeenCalled();
  });

  it('leaves them for a person without the build right, and says so', async () => {
    const s = setup();
    const reader = {
      ...person,
      identity: { viewer: { ...person.identity.viewer, rights: ['read:chats'] } },
    } as unknown as TurnPerson;
    await turnAndLook(s, { person: reader });
    expect(s.chats.send).not.toHaveBeenCalled();
    expect(s.chat.messages.at(-1)?.text).toBe(
      'Autopilot left the second look’s findings for you: your rights do not include build.',
    );
  });

  it('gives them back when the send throws, and quietly when the chat is gone', async () => {
    const s = setup();
    s.chats.send.mockRejectedValueOnce(new Error('refused'));
    await turnAndLook(s);
    await vi.waitFor(() => expect(s.fresh.read('journeys').review?.auto).toBeUndefined());
    expect(s.chat.messages.at(-1)?.text).toContain('didn’t finish');
    const t = setup();
    t.chats.send.mockResolvedValueOnce(null);
    await turnAndLook(t);
    await vi.waitFor(() => expect(t.fresh.read('journeys').review?.auto).toBeUndefined());
    expect(t.fresh.read('journeys').review?.findings.every((f) => !f.answer)).toBe(true);
    expect(t.chat.messages.some((m) => m.text.includes('Autopilot'))).toBe(false);
  });

  it('acts for the person who pressed Look again', async () => {
    const s = setup();
    const again = freshRoutes(s.fresh, s.root, s.chats).find(
      (r) => r.path === '/api/fresh/:step/again',
    );
    expect(
      await again?.handle({
        params: { step: 'journeys' },
        identity: person.identity,
        hosted: true,
      } as unknown as UiRequest),
    ).toEqual({ status: 202, body: { ok: true } });
    await answer(s.launches[0], two);
    expect(s.chats.send.mock.calls[0]?.[4]).toMatchObject({
      identity: person.identity,
      hosted: true,
      fromFresh: true,
    });
  });
});
