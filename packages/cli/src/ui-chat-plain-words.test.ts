import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { askText } from './commands/ui/chat/ask-person.ts';
import { plainAgain, unplainWords } from './commands/ui/chat/plain-words.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { done, reply, studio, type Turn } from './test/channel-studio.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(clearProducts);

describe('the plain-words check', () => {
  it('finds the plan’s own labels, file names and engineering words, each once', () => {
    expect(
      unplainWords(
        'Team facts and plays go into C-013; writing from a play’s shape waits for later, so C-013 stays one branch',
      ),
    ).toEqual(['C-013', 'branch']);
    expect(unplainWords('Journey J17 needs a new endpoint and PV-010')).toEqual([
      'J17',
      'endpoint',
      'PV-010',
    ]);
    // A file names its own label once, as the file.
    expect(unplainWords('Read plan/changes/C-013-teams-and-shared-spaces.md first')).toEqual([
      'plan/changes/C-013-teams-and-shared-spaces.md',
    ]);
    expect(unplainWords('A migration, two commits and a schema on the repo')).toEqual([
      'migration',
      'commits',
      'schema',
      'repo',
    ]);
    expect(unplainWords('Una migración en otro repositorio')).toEqual(['migración', 'repositorio']);
  });

  it('lets plain words through, and an engineering word a bracket right after explains', () => {
    for (const plain of [
      'Reminders go out by email in the first version; text messages come later',
      'English and Spanish from day one // Your first buyers are in Mexico.',
      'Should volunteers book up to two weeks ahead?',
      'Keep it on a branch (a separate copy of the work) until you approve it',
      'Help pages at https://example.com/help',
    ])
      expect(unplainWords(plain), plain).toEqual([]);
  });

  it('asks the agent again, naming the words, only when a question or a choice has any', () => {
    vi.stubEnv('LC_ALL', 'en');
    expect(
      plainAgain(
        [{ question: 'Warm or Bold?', context: 'It sets the look.', recommend: 'Warm' }],
        [{ choice: 'Email first', context: 'Ready sooner.' }],
      ),
    ).toBeUndefined();
    const again = plainAgain(
      [{ question: 'Keep C-013 as one branch?', recommend: 'Yes' }],
      [{ choice: 'Email first', context: 'J17 waits for later' }],
    );
    expect(again).toContain('“C-013”, “branch”, “J17”');
    expect(again).toContain('write every question and every choice of your last reply again');
    expect(again).toContain('change no files');
    vi.stubEnv('LC_ALL', 'es');
    expect(plainAgain([], [{ choice: 'Todo en C-013' }])).toContain(
      'Vuelve a escribir todas las preguntas y todas las elecciones',
    );
    vi.unstubAllEnvs();
  });
});

/** A turn's reply: its lines, each with this launch's id in place of `<id>`. */
const says = (...lines: string[]): Turn => ({
  events: (launch) => [
    reply(['Done.', ...lines.map((line) => line.replace('<id>', launch))].join('\n')),
    done,
  ],
});
const unplain = says(
  'ape-ask: turn=<id> Should C-013 stay one branch? => Yes',
  'ape-for-you: turn=<id> Team facts and plays go into C-013',
);
const rewritten = says(
  'ape-ask: turn=<id> Should the first version stay small? // It is ready sooner; adding more makes it later. => Yes, keep it small',
  'ape-for-you: turn=<id> Teams share their saved facts from day one // Change it if teams can wait.',
);

describe('a turn whose questions or choices were not plain', () => {
  const run = async (turns: Turn[]) => {
    vi.stubEnv('LC_ALL', 'en');
    const { engine, inputs, ended } = studio(turns);
    const chat = await engine.create({ work: 'loop', page: 'journeys' });
    await engine.send(chat.id, 'Write the journeys.');
    await vi.waitFor(() => expect(inputs).toHaveLength(2), { timeout: 20_000 });
    await ended(chat.id);
    return { engine, inputs, now: engine.get(chat.id) as Chat };
  };

  it('asks the agent once more in plain words, and the card shows that turn’s lines', async () => {
    const { engine, inputs, now } = await run([unplain, rewritten]);
    try {
      expect(inputs[1]).toContain('“C-013”, “branch”');
      expect(now.waiting?.questions).toEqual([
        {
          question: 'Should the first version stay small?',
          context: 'It is ready sooner; adding more makes it later.',
          recommend: 'Yes, keep it small',
        },
      ]);
      expect(now.chosen?.items).toEqual([
        {
          choice: 'Teams share their saved facts from day one',
          context: 'Change it if teams can wait.',
        },
      ]);
      // The chat says why the studio asked again.
      const notes = now.messages.filter((m) => m.text === askText('ask.againNote'));
      expect(notes.map((m) => m.from)).toEqual(['system']);
    } finally {
      await engine.shutdown();
      vi.unstubAllEnvs();
    }
  });

  it('never asks a third time: still not plain, the second turn’s lines are shown as they are', async () => {
    const { engine, inputs, now } = await run([unplain, unplain]);
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(inputs).toHaveLength(2);
      expect(now.state).toBe('idle');
      expect(now.waiting?.questions).toEqual([
        { question: 'Should C-013 stay one branch?', recommend: 'Yes' },
      ]);
    } finally {
      await engine.shutdown();
      vi.unstubAllEnvs();
    }
  });

  it('keeps the first lines when the second turn writes none, so nothing is lost', async () => {
    const { engine, now } = await run([unplain, says()]);
    try {
      expect(now.waiting?.questions).toEqual([
        { question: 'Should C-013 stay one branch?', recommend: 'Yes' },
      ]);
      expect(now.chosen?.items).toEqual([{ choice: 'Team facts and plays go into C-013' }]);
    } finally {
      await engine.shutdown();
      vi.unstubAllEnvs();
    }
  });
});
