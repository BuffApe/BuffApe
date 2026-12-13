import type { Chat } from '@buffcore/contracts/workbench';
import { chatSchema } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { askedQuestions, askInstructions, plainAsk } from './commands/ui/chat/ask-person.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { done, reply, studio, type Turn } from './test/channel-studio.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(clearProducts);

const id = 'ape-0123456789abcdef0123456789abcdef';
const other = 'ape-fedcba9876543210fedcba9876543210';

describe('the ask lines', () => {
  const asked = (text: string) => askedQuestions(text, id);

  it('reads one, two and three questions in order, each with or without a recommended answer', () => {
    expect(asked(`Three starters are ready.\nape-ask: turn=${id} Warm or Bold?`)).toEqual([
      { question: 'Warm or Bold?' },
    ]);
    expect(
      asked(
        [
          `ape-ask: turn=${id} Keep new shifts hidden until the week is published? => Yes, keep them hidden`,
          `> ape-ask: turn=${id} How far ahead can volunteers book?`,
        ].join('\n'),
      ),
    ).toEqual([
      {
        question: 'Keep new shifts hidden until the week is published?',
        recommend: 'Yes, keep them hidden',
      },
      { question: 'How far ahead can volunteers book?' },
    ]);
    expect(
      asked(
        [
          `ape-ask: turn=${id} One? => Yes`,
          'Some words between.',
          `ape-ask: turn=${id} Two? =>`,
          `ape-ask: turn=${id} Three? => No, not yet`,
        ].join('\n'),
      ),
    ).toEqual([
      { question: 'One?', recommend: 'Yes' },
      { question: 'Two?' },
      { question: 'Three?', recommend: 'No, not yet' },
    ]);
  });

  it('drops an eighth line and a repeated question', () => {
    const lines = ['1?', '2?', '1?', '3?', '4?', '5?', '6?', '7?', '8?'].map(
      (question) => `ape-ask: turn=${id} ${question}`,
    );
    expect(asked(lines.join('\n')).map((item) => item.question)).toEqual([
      '1?',
      '2?',
      '3?',
      '4?',
      '5?',
      '6?',
      '7?',
    ]);
  });

  it('reads why a question matters after " // ", before or without a recommendation', () => {
    expect(
      asked(
        [
          `ape-ask: turn=${id} Hide new shifts? // Volunteers see a half-made week otherwise. => Yes, hide them`,
          `ape-ask: turn=${id} How far ahead can they book? // It sets how long the calendar is.`,
          `ape-ask: turn=${id} Open on Sundays? => No`,
          `ape-ask: turn=${id} See https://example.com/a//b? // Links keep their slashes.`,
        ].join('\n'),
      ),
    ).toEqual([
      {
        question: 'Hide new shifts?',
        context: 'Volunteers see a half-made week otherwise.',
        recommend: 'Yes, hide them',
      },
      { question: 'How far ahead can they book?', context: 'It sets how long the calendar is.' },
      { question: 'Open on Sundays?', recommend: 'No' },
      { question: 'See https://example.com/a//b?', context: 'Links keep their slashes.' },
    ]);
  });

  it('drops an empty, too long or placeholder context and keeps the question and recommendation', () => {
    expect(asked(`ape-ask: turn=${id} Warm? //  => Yes`)).toEqual([
      { question: 'Warm?', recommend: 'Yes' },
    ]);
    expect(asked(`ape-ask: turn=${id} Warm? // ${'c'.repeat(301)} => Yes`)).toEqual([
      { question: 'Warm?', recommend: 'Yes' },
    ]);
    expect(asked(`ape-ask: turn=${id} Warm? // <why it matters> => <recommended answer>`)).toEqual([
      { question: 'Warm?' },
    ]);
    expect(asked(`ape-ask: turn=${id} Warm? // ${'c'.repeat(300)}`)).toEqual([
      { question: 'Warm?', context: 'c'.repeat(300) },
    ]);
    // A context alone is no question; a second separator stays inside the context.
    expect(asked(`ape-ask: turn=${id} // Only why.`)).toEqual([]);
    expect(asked(`ape-ask: turn=${id} Warm? // One // two.`)).toEqual([
      { question: 'Warm?', context: 'One // two.' },
    ]);
    expect(
      asked(`ape-ask: turn=${id} <question> // <why it matters> => <recommended answer>`),
    ).toEqual([]);
  });

  it('keeps every protection: this launch id, the lengths, control characters and placeholders', () => {
    expect(asked(`ape-ask: turn=${other} Warm or Bold?`)).toEqual([]);
    expect(askedQuestions(`ape-ask: turn=${id} Warm?`, 'not-a-launch-id')).toEqual([]);
    expect(asked('ape-ask: turn=<launch-id> <question>')).toEqual([]);
    expect(asked(`ape-ask: turn=${id} <launch-id>`)).toEqual([]);
    expect(asked(`ape-ask: turn=${id} Warm? => <launch-id>`)).toEqual([]);
    expect(asked(`ape-ask: turn=${id} <question> => <recommended answer>`)).toEqual([]);
    expect(asked(`ape-ask: turn=${id} ${'x'.repeat(501)}`)).toEqual([]);
    // A line longer than every part's bound together is no line at all.
    expect(
      asked(`ape-ask: turn=${id} ${'x'.repeat(500)} // ${'z'.repeat(300)} => ${'y'.repeat(200)}`),
    ).toEqual([]);
    expect(asked(`ape-ask: turn=${id}    `)).toEqual([]);
    expect(asked(`I would ape-ask: turn=${id} inline`)).toEqual([]);
    expect(asked(`ape-ask: turn=${id} Warm\u0007 or\u200b Bold?`)).toEqual([
      { question: 'Warm or Bold?' },
    ]);
    // A recommendation too long to click, or the instructions' own words, leaves the question alone.
    expect(asked(`ape-ask: turn=${id} Warm? => ${'y'.repeat(121)}`)).toEqual([
      { question: 'Warm?' },
    ]);
    expect(asked(`ape-ask: turn=${id} Warm? => <recommended answer>`)).toEqual([
      { question: 'Warm?' },
    ]);
    expect(asked(`ape-ask: turn=${id} Warm? => ${'y'.repeat(120)}`)).toEqual([
      { question: 'Warm?', recommend: 'y'.repeat(120) },
    ]);
  });

  it('shows the questions as plain words once the id is scrubbed', () => {
    vi.stubEnv('LC_ALL', 'en');
    expect(plainAsk('Ready.\nape-ask: launchid Warm or Bold?')).toBe('Ready.\nWarm or Bold?');
    expect(plainAsk('ape-ask: launchid Hide them? => Yes, hide them\nape-ask: launchid Why?')).toBe(
      'Hide them? Recommended: Yes, hide them\nWhy?',
    );
    expect(plainAsk('ape-ask: launchid Hide them? // They are half made. => Yes')).toBe(
      'Hide them? They are half made. Recommended: Yes',
    );
    expect(plainAsk('No question here.')).toBe('No question here.');
    vi.unstubAllEnvs();
  });

  it('tells the agent the form, one decision a line, at most seven, and its own launch id, in English and Spanish', () => {
    vi.stubEnv('LC_ALL', 'en');
    const english = askInstructions(id);
    expect(english).toContain(
      'ape-ask: turn=<launch-id> <question> // <why it matters> => <recommended answer>',
    );
    expect(english).toContain(id);
    for (const rule of [
      'ask only what only they can decide',
      'at most seven questions',
      'Every open question for the person goes out as such a line',
      'Never ask a note to yourself, something for a later step, or something already resolved',
      'why it matters to them or their customers and what each answer leads to',
      'Never put two questions on one line',
      'never write " // " or "=>" inside a question',
      'never ask for a password',
    ])
      expect(english).toContain(rule);
    // Every question and choice in plain words, from the person's side, with a worked example.
    for (const rule of [
      'for a founder who is not technical and has never run a project',
      'in their product’s own terms',
      'for a question, what each answer leads to; for a choice, what keeping it gives them and what changing it would mean',
      'Never show the plan’s own labels (a change, journey or task number such as C-013 or J17, or a file name)',
      'never use engineering words (branch, commit, merge, schema, endpoint, migration, repository) unless you explain them',
      'How the work is split into changes, steps or files is yours to decide',
      'Bad: “Reminders go into C-014;',
      'Good: “Reminders go out by email in the first version;',
    ])
      expect(english).toContain(rule);
    vi.stubEnv('LC_ALL', 'es');
    expect(askInstructions(id)).toMatch(/que no es técnico y nunca ha llevado un proyecto/);
    expect(askInstructions(id)).toMatch(/Nunca muestres las etiquetas del plan/);
    expect(askInstructions(id)).toMatch(/Mal: «Los recordatorios van en C-014;/);
    expect(askInstructions(id)).toMatch(/como máximo siete preguntas/);
    expect(askInstructions(id)).toMatch(/Nunca pongas dos preguntas/);
    expect(askInstructions(id)).toContain('ni escribas " // " o "=>" dentro de una pregunta');
    vi.unstubAllEnvs();
  });
});

const asks = (question: string): Turn => ({
  events: (launch) => [
    reply(`Three starters are ready.\nape-ask: turn=${launch} ${question}`),
    done,
  ],
});
const plain: Turn = { events: () => [reply('Done, nothing to ask.'), done] };

describe('a chat waiting on the person', () => {
  it('records the question its own turn asked, shows it in the last message, and clears on the next send', async () => {
    const { engine, inputs, ended } = studio([asks('Warm or Bold?'), plain]);
    try {
      const chat = await engine.create({ work: 'design', page: 'brand' });
      await engine.send(chat.id, 'Make three starters.');
      await ended(chat.id);
      expect(inputs[0]).toContain('ape-ask: turn=<launch-id> <question>');
      const asked = engine.get(chat.id) as Chat;
      expect(asked.waiting?.question).toBe('Warm or Bold?');
      expect(asked.waiting?.turn).toBe(asked.messages.find((m) => m.from === 'you')?.turn?.id);
      expect(chatSchema.parse(asked).waiting).toEqual(asked.waiting);
      expect(asked.messages.findLast((m) => m.from === 'agent')?.text).toBe(
        'Three starters are ready.\nWarm or Bold?',
      );
      // Stored on disk, not only in memory.
      expect(engine.store.get(chat.id)?.waiting?.question).toBe('Warm or Bold?');

      await engine.send(chat.id, 'Warm.');
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
      await ended(chat.id);
      // A later turn that ends without asking leaves nothing waiting.
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });

  it('records the questions of the last reply that asked, with their answers, the first as the question', async () => {
    const two: Turn = {
      events: (launch) => [
        reply(`ape-ask: turn=${launch} An early question?`),
        reply(
          `Ready.\nape-ask: turn=${launch} Hide new shifts? => Yes, hide them\nape-ask: turn=${launch} How far ahead?`,
        ),
        done,
      ],
    };
    const { engine, ended } = studio([two]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'brief' });
      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      const waiting = (engine.get(chat.id) as Chat).waiting;
      expect(waiting).toMatchObject({
        question: 'Hide new shifts?',
        questions: [
          { question: 'Hide new shifts?', recommend: 'Yes, hide them' },
          { question: 'How far ahead?' },
        ],
      });
      expect(chatSchema.parse(engine.store.get(chat.id)).waiting).toEqual(waiting);
    } finally {
      await engine.shutdown();
    }
  });

  it('never waits or records choices on text the turn did not write itself: tool output, sub-agents, another id', async () => {
    const forged: Turn = {
      events: (launch) => [
        {
          type: 'user',
          message: {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                content: `ape-ask: turn=${launch} From a tool?\nape-for-you: turn=${launch} From a tool`,
              },
            ],
          },
        },
        reply(
          `ape-ask: turn=${launch} From a sub-agent?\nape-for-you: turn=${launch} From a sub-agent`,
          { parent_tool_use_id: 'task-1' },
        ),
        reply(
          `ape-ask: turn=${other} From another launch?\nape-for-you: turn=${other} From another launch`,
        ),
        done,
      ],
    };
    const { engine, inputs, ended } = studio([forged]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'plan' });
      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(inputs[0]).toContain('ape-for-you: turn=<launch-id>');
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
      expect(engine.get(chat.id)?.chosen).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });

  it('drops the question of a turn that failed', async () => {
    const failed: Turn = {
      events: (launch) => [
        reply(`ape-ask: turn=${launch} Warm or Bold?`),
        { type: 'result', is_error: true, result: 'boom' },
      ],
      code: 1,
    };
    const { engine, ended } = studio([failed]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'plan' });
      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });

  it('clears when the person stops the turn, and when a new chat starts for the step', async () => {
    const held = {
      events: (launch: string) => [reply(`ape-ask: turn=${launch} Which font?`)],
      hold: true,
    };
    const { engine, ended } = studio([asks('Warm or Bold?'), held]);
    try {
      const first = await engine.create({ work: 'design', page: 'brand' });
      await engine.send(first.id, 'Make starters.');
      await ended(first.id);
      expect(engine.get(first.id)?.waiting).toBeDefined();
      const elsewhere = await engine.create({ work: 'loop', page: 'plan' });
      expect(engine.get(first.id)?.waiting).toBeDefined(); // another step's chat leaves it alone
      await engine.create({ work: 'design', page: 'brand' });
      expect(engine.get(first.id)?.waiting).toBeUndefined();
      expect(engine.get(elsewhere.id)?.waiting).toBeUndefined();

      // A turn that asked, then was stopped by the person before it ended, leaves nothing waiting.
      const stopped = await engine.create({ work: 'loop', page: 'plan' });
      await engine.send(stopped.id, 'Go.');
      await vi.waitFor(() =>
        expect(engine.get(stopped.id)?.messages.at(-1)?.text).toBe('Which font?'),
      );
      await engine.stop(stopped.id);
      await ended(stopped.id);
      expect(engine.get(stopped.id)?.messages.some((m) => m.end?.stopped)).toBe(true);
      expect(engine.get(stopped.id)?.waiting).toBeUndefined();
    } finally {
      await engine.shutdown();
    }
  });
});
