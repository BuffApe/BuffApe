// Autopilot's fix turn answers none of the person's questions: they keep waiting through it, and
// only questions it asks itself replace them; a person's send still answers them. A fix turn that
// failed or was stopped before editing a file gives its findings back. Fake agents only.
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import type { TurnPerson } from './commands/ui/chat/person.ts';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { done, reply, studio, type Turn } from './test/channel-studio.ts';
import { answer, fakeAgent, planningChat } from './test/fresh-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(clearProducts);
afterEach(() => vi.unstubAllEnvs());

const person = {
  identity: {
    viewer: { name: 'Owner', email: 'owner@example.test', role: 'Owner', rights: 'all' },
  },
  hosted: true,
} as unknown as TurnPerson;
const asks = (...questions: string[]): Turn => ({
  events: (launch) => [
    reply(['Done.', ...questions.map((q) => `ape-ask: turn=${launch} ${q} => Yes`)].join('\n')),
    done,
  ],
});
const findings = JSON.stringify({ findings: ['Name the roles.'] });

/** A Brief turn that asks; then Look again, whose finding Autopilot sends as the fix turn. */
async function asked(fix: Turn, then: Turn[] = [], stop = false) {
  vi.stubEnv('LC_ALL', 'en');
  const { engine, ended } = studio([asks('Is the read-back right?'), fix, ...then]);
  const looks = fakeAgent();
  const fresh = new FreshLooks(engine.root, looks.start, vi.fn());
  fresh.connect(engine);
  const chat = await engine.create({ work: 'planning', page: 'brief' });
  await engine.send(chat.id, 'Write the brief.');
  await ended(chat.id);
  const before = engine.get(chat.id)?.waiting;
  expect(before?.question).toBe('Is the read-back right?');
  fresh.lookAgain('brief', {}, { person });
  await answer(looks.launches[0], findings);
  await vi.waitFor(() =>
    expect(engine.get(chat.id)?.messages.some((m) => m.text.startsWith('Fix this thing'))).toBe(
      true,
    ),
  );
  // The questions wait on while the fix turn runs.
  expect(engine.get(chat.id)?.waiting).toEqual(before);
  if (stop) {
    await vi.waitFor(() =>
      expect(engine.get(chat.id)?.messages.some((m) => m.text.includes('Keep two roles?'))).toBe(
        true,
      ),
    );
    await engine.stop(chat.id);
  }
  await ended(chat.id);
  return { engine, ended, chat, before, fresh };
}

describe('the person’s questions through Autopilot’s fix turn', () => {
  it('stay when the fix turn asks nothing', async () => {
    const { engine, chat, before } = await asked({ events: () => [reply('Fixed.'), done] });
    try {
      expect(engine.get(chat.id)?.waiting).toEqual(before);
      expect(engine.store.get(chat.id)?.waiting).toEqual(before);
    } finally {
      await engine.shutdown();
    }
  });

  it('are replaced by the questions the fix turn asks', async () => {
    const { engine, chat } = await asked(asks('Keep two roles?'));
    try {
      expect(engine.get(chat.id)?.waiting?.question).toBe('Keep two roles?');
    } finally {
      await engine.shutdown();
    }
  });

  it('stay when the fix turn fails, even after asking its own', async () => {
    const failed: Turn = {
      events: (launch) => [
        reply(`Done.
ape-ask: turn=${launch} Keep two roles? => Yes`),
        { type: 'result', is_error: true, result: 'boom' },
      ],
      code: 1,
    };
    const { engine, chat, before } = await asked(failed);
    try {
      expect(engine.get(chat.id)?.messages.some((m) => m.end?.failed)).toBe(true);
      expect(engine.get(chat.id)?.waiting).toEqual(before);
    } finally {
      await engine.shutdown();
    }
  });

  it('stay when the fix turn is stopped, even after asking its own', async () => {
    const held: Turn = {
      events: (launch) => [
        reply(`Done.
ape-ask: turn=${launch} Keep two roles? => Yes`),
      ],
      hold: true,
    };
    const { engine, chat, before } = await asked(held, [], true);
    try {
      expect(engine.get(chat.id)?.messages.some((m) => m.end?.stopped)).toBe(true);
      expect(engine.get(chat.id)?.waiting).toEqual(before);
    } finally {
      await engine.shutdown();
    }
  });

  it('are still answered by a person’s send', async () => {
    const quiet = { events: () => [reply('Fixed.'), done] };
    const { engine, chat, ended } = await asked(quiet, [quiet]);
    try {
      await engine.send(chat.id, 'Yes, it is right.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });
});

describe('a fix turn that did nothing gives its findings back', () => {
  const tool = (verb: 'read' | 'edit') => ({
    from: 'agent' as const,
    text: `${verb} plan/journeys.md`,
    at: new Date().toISOString(),
    tool: { verb, targets: ['plan/journeys.md'] },
  });
  const end = (messages: Chat['messages'], failed: boolean, stopped = false) => {
    const chat = { ...planningChat(), messages: [...planningChat().messages] };
    const firstMessage = chat.messages.length;
    chat.messages.push(...messages);
    const ended = vi.fn();
    const run = {
      chat,
      firstMessage,
      stopped,
      fromFresh: true,
      fresh: { afterTurn: vi.fn(), ended },
    };
    recordTurnEnd(run as unknown as Active, failed);
    return ended.mock.calls[0]?.[1];
  };

  it('counts a failed turn that only read as idle, and one that edited as not', () => {
    expect(end([tool('read')], true)).toEqual({ fromFresh: true, idle: true });
    expect(end([tool('edit')], true)).toEqual({ fromFresh: true, idle: false });
  });

  it('counts a stopped turn before any edit as idle, and a turn that ended well as not', () => {
    expect(end([], true, true)).toEqual({ fromFresh: true, idle: true });
    expect(end([tool('edit')], true, true)).toEqual({ fromFresh: true, idle: false });
    expect(end([tool('read')], false)).toEqual({ fromFresh: true, idle: false });
  });
});
