import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { chatSchema, studioStateSchema } from '@buffcore/contracts/workbench';
import { expect, it, vi } from 'vitest';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { chatSummary, turnFact, withTurn } from './commands/ui/chat/turn-fact.ts';

const at = (s: number) => new Date(Date.UTC(2026, 10, 22, 9, 0, s)).toISOString();
const chat = (state: Chat['state'], ...messages: Chat['messages']): Chat => ({
  id: 'c1',
  title: 'work',
  page: 'work',
  work: 'coding',
  change: 'C-001',
  agent: 'claude',
  state,
  messages: [{ from: 'you', text: 'Build it', at: at(0) }, ...messages],
});
const end = (end: Chat['messages'][number]['end'], text = 'Ended'): Chat['messages'][number] => ({
  from: 'system',
  text,
  at: at(30),
  end,
});

it('has no fact before a turn has run', () => {
  expect(turnFact({ ...chat('idle'), messages: [] })).toBeUndefined();
  expect(turnFact(chat('idle'))).toBeUndefined();
});

it('is running only while no end is recorded and the run is in flight', () => {
  const fact = turnFact(chat('running', { from: 'agent', text: 'Working on it', at: at(3) }));
  expect(fact).toMatchObject({ state: 'running', startedAgent: true, startedAt: at(0) });
});

it('reads how an ended turn ended from its end line', () => {
  const finished = chat(
    'idle',
    { from: 'agent', text: 'All done.', at: at(5) },
    end({ seconds: 30 }),
  );
  expect(turnFact(finished)).toMatchObject({
    state: 'ended',
    how: 'finished',
    lastMessage: 'All done.',
    endedAt: at(30),
    startedAgent: true,
  });
  const failed = chat(
    'failed',
    { from: 'system', text: 'The agent could not start.', at: at(4) },
    end({ seconds: 30, failed: true }),
  );
  expect(turnFact(failed)).toMatchObject({
    how: 'failed',
    reason: 'The agent could not start.',
    startedAgent: false,
  });
  const stopped = chat('idle', end({ seconds: 30, failed: true, stopped: true }));
  expect(turnFact(stopped)).toMatchObject({ how: 'stopped', startedAgent: false });
});

it('calls a failed state without an end line a failed turn with its last system sentence', () => {
  const lost = chat('failed', { from: 'system', text: 'The studio restarted.', at: at(9) });
  expect(turnFact(lost)).toMatchObject({
    state: 'ended',
    how: 'failed',
    reason: 'The studio restarted.',
  });
});

it('marks a turn the studio already ran again, and serves the fact in both views', () => {
  const again = chat(
    'failed',
    { from: 'system', text: 'Starting again.', at: at(2), retry: true },
    end({ seconds: 3, failed: true }),
  );
  expect(turnFact(again)?.retried).toBe(true);
  expect(chatSchema.parse(withTurn(again)).turn?.how).toBe('failed');
  expect(chatSummary(again)).toMatchObject({ id: 'c1', change: 'C-001', turn: { how: 'failed' } });
  expect(chatSummary(chat('idle'))).not.toHaveProperty('turn');
});

it('stays running while the stored state says the run is in flight, even after its end line', () => {
  const late = chat('running', { from: 'agent', text: 'Done.', at: at(5) }, end({ seconds: 9 }));
  expect(turnFact(late)).toMatchObject({ state: 'running', startedAgent: true });
});

it('counts a recorded tool call as the agent having started', () => {
  const tool = chat(
    'failed',
    { from: 'system', text: 'Read a file', at: at(3), tool: { verb: 'read', targets: ['a.ts'] } },
    end({ seconds: 9, failed: true }),
  );
  expect(turnFact(tool)).toMatchObject({ how: 'failed', startedAgent: true });
});

it('never starts a turn at a comment, so a stopped turn keeps its fact', () => {
  const stopped = chat(
    'idle',
    { from: 'system', text: 'The agent stopped.', at: at(4) },
    end({ seconds: 9, failed: true }),
    { from: 'you', text: 'A note for later.', at: at(60), comment: true },
  );
  expect(turnFact(stopped)).toMatchObject({
    how: 'failed',
    reason: 'The agent stopped.',
    endedAt: at(30),
    startedAt: at(0),
  });
  const onlyComment = {
    ...chat('idle'),
    messages: [{ from: 'you' as const, text: 'Hi', at: at(1), comment: true }],
  };
  expect(turnFact(onlyComment)).toBeUndefined();
});

it('marks the comments route messages as comments', async () => {
  const root = mkdtempSync(join(tmpdir(), 'comment-'));
  try {
    const engine = new ChatEngine(root, { start: vi.fn(), detect: async () => [] });
    const made = engine.store.create({ work: 'loop', page: 'plan' }, 'claude');
    const route = chatRoutes(engine).find((r) => r.path === '/api/chats/:id/comments');
    const answer = await route?.handle({
      params: { id: made.id },
      body: async () => ({ text: 'A comment' }),
    } as never);
    expect(answer).toMatchObject({ status: 202 });
    expect(engine.store.get(made.id)?.messages.at(-1)).toMatchObject({
      text: 'A comment',
      comment: true,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('names each chat’s step and how many of its questions wait, as the studio state accepts', () => {
  const asked = (waiting: Chat['waiting']) => ({ ...chat('idle'), page: 'brief', waiting });
  const at0 = at(1);
  const three = asked({
    question: 'A?',
    questions: [{ question: 'A?' }, { question: 'B?' }, { question: 'C?' }],
    at: at0,
    turn: 't',
  });
  const one = asked({ question: 'A?', at: at0, turn: 't' });
  expect(chatSummary(three)).toMatchObject({ page: 'brief', openQuestions: 3 });
  expect(chatSummary(one)).toMatchObject({ openQuestions: 1 });
  expect(chatSummary(chat('idle'))).toMatchObject({ page: 'work' });
  expect(chatSummary(chat('idle'))).not.toHaveProperty('openQuestions');
  const summaries = [three, one, chat('idle')].map((c) => chatSummary(c));
  expect(studioStateSchema.shape.chats.parse(summaries)).toEqual(summaries);
});
