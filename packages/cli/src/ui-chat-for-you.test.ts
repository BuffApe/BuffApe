import {
  type Chat,
  type ChosenItem,
  chatSchema,
  MAX_CHOICES,
  MAX_SETTLED,
} from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  forYouItems,
  forYouReporter,
  plainForYou,
  teachForYou,
} from './commands/ui/chat/for-you-lines.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import type { ChatEngine } from './commands/ui/chat/turn.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { done, reply, studio, type Turn } from './test/channel-studio.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(clearProducts);

const id = 'ape-0123456789abcdef0123456789abcdef';
const other = 'ape-fedcba9876543210fedcba9876543210';

describe('the for-you lines', () => {
  it('reads each choice of this launch, in order, as plain words', () => {
    expect(
      forYouItems(
        [
          'The brief is written.',
          `ape-for-you: turn=${id} English and Spanish from day one`,
          `> ape-for-you: turn=${id} Volunteers book up to two weeks ahead`,
        ].join('\n'),
        id,
      ),
    ).toEqual([
      { choice: 'English and Spanish from day one' },
      { choice: 'Volunteers book up to two weeks ahead' },
    ]);
  });

  it('reads why a choice matters after " // ", and drops a context it cannot use', () => {
    const chose = (text: string) => forYouItems(text, id);
    expect(
      chose(
        `ape-for-you: turn=${id} Reminders by email first // Ready sooner, and free. Change it for texts, at a cost per message.`,
      ),
    ).toEqual([
      {
        choice: 'Reminders by email first',
        context: 'Ready sooner, and free. Change it for texts, at a cost per message.',
      },
    ]);
    // A link's slashes are no context.
    expect(chose(`ape-for-you: turn=${id} Docs at https://example.com/help`)).toEqual([
      { choice: 'Docs at https://example.com/help' },
    ]);
    // The instructions' own words, an empty or too long context: the choice stays, alone.
    for (const context of ['<why it matters and what changing it would mean>', '', 'x'.repeat(301)])
      expect(chose(`ape-for-you: turn=${id} English only // ${context}`)).toEqual([
        { choice: 'English only' },
      ]);
    expect(chose(`ape-for-you: turn=${id} English only // ${'x'.repeat(300)}`)).toEqual([
      { choice: 'English only', context: 'x'.repeat(300) },
    ]);
    // No choice before the context: nothing.
    expect(chose(`ape-for-you: turn=${id} // Why it matters`)).toEqual([]);
  });

  it('keeps every protection: this launch id, the length, control characters and placeholders', () => {
    const chose = (text: string) => forYouItems(text, id);
    expect(chose(`ape-for-you: turn=${other} English only`)).toEqual([]);
    expect(forYouItems(`ape-for-you: turn=${id} English only`, 'not-a-launch-id')).toEqual([]);
    expect(chose('ape-for-you: turn=<launch-id> <your choice>')).toEqual([]);
    expect(chose(`ape-for-you: turn=${id} <your choice>`)).toEqual([]);
    expect(chose(`ape-for-you: turn=${id} Keep <launch-id>`)).toEqual([]);
    expect(chose(`ape-for-you: turn=${id} ${'x'.repeat(301)}`)).toEqual([]);
    expect(chose(`ape-for-you: turn=${id} ${'x'.repeat(300)}`)).toEqual([
      { choice: 'x'.repeat(300) },
    ]);
    expect(chose(`I ape-for-you: turn=${id} inline`)).toEqual([]);
    expect(chose(`ape-for-you: turn=${id} English\u0007 only\u200b`)).toEqual([
      { choice: 'English only' },
    ]);
    // The Auto choice's own line is another marker.
    expect(chose(`ape-choice: turn=${id} model=opus`)).toEqual([]);
  });

  it('collects a taught turn’s choices across its replies: each once, within a bound', () => {
    const untaught: { launchId: string; chosen?: ChosenItem[] } = { launchId: id };
    forYouReporter(untaught)(`ape-for-you: turn=${id} Choice 0`);
    expect(untaught.chosen).toBeUndefined();
    const selection: { launchId: string; forYou?: boolean; chosen?: ChosenItem[] } = {
      launchId: id,
      forYou: true,
    };
    const report = forYouReporter(selection);
    report('Nothing chosen yet.');
    expect(selection.chosen).toBeUndefined();
    report(`ape-for-you: turn=${id} Choice 0\nape-for-you: turn=${id} Choice 1`);
    // More than seven: the settled ones drop at the turn's end, and the record keeps seven.
    const bound = MAX_CHOICES + MAX_SETTLED;
    report(
      Array.from({ length: bound + 5 }, (_, i) => `ape-for-you: turn=${id} Choice ${i}`).join('\n'),
    );
    expect(selection.chosen).toEqual(
      Array.from({ length: bound }, (_, i) => ({ choice: `Choice ${i}` })),
    );
  });

  it('is taught only on Autopilot’s planning and design turns', () => {
    vi.stubEnv('LC_ALL', 'en');
    for (const [level, work] of [
      ['auto', 'coding'],
      ['auto', 'tests'],
      ['auto', 'fixes'],
      ['review', 'planning'],
      ['guide', 'design'],
    ] as const) {
      const selection: { launchId: string; forYou?: boolean } = { launchId: id };
      expect(teachForYou(selection, level, work)).toBe('');
      expect(selection.forYou).toBeUndefined();
    }
    expect(teachForYou(undefined, 'auto', 'planning')).toBe('');
    for (const work of ['planning', 'loop', 'design'] as const) {
      const selection: { launchId: string; forYou?: boolean } = { launchId: id };
      const taught = teachForYou(selection, 'auto', work);
      expect(taught).toContain(
        'ape-for-you: turn=<launch-id> <your choice> // <why it matters and what changing it would mean>',
      );
      // Each choice says why it matters and what changing it would mean, in the person's terms.
      expect(taught).toContain('why it matters to them and what changing it would mean');
      expect(taught).toContain('List only what the person would care about');
      expect(taught).toContain('English and Spanish from day one');
      // A kept or changed choice is settled: the agent never lists it back.
      expect(taught).toContain('List only the choices you made in this reply.');
      expect(taught).toContain(
        'A choice the person kept or changed is settled: never list it again.',
      );
      expect(taught).toContain('apply their words and don’t list it back');
      expect(taught).not.toContain('list again');
      // Autopilot decides, and asks only what only the person can decide.
      expect(taught).toContain('The person chose Autopilot so you carry on without them.');
      expect(taught).toContain('confirming the Brief’s read-back');
      expect(taught).toContain('Aim to ask no questions at all.');
      expect(selection.forYou).toBe(true);
    }
    vi.stubEnv('LC_ALL', 'es');
    expect(teachForYou({ launchId: id }, 'auto', 'planning')).toMatch(
      /conservó o cambió está resuelta: nunca la vuelvas a escribir/,
    );
    expect(teachForYou({ launchId: id }, 'auto', 'planning')).toMatch(/no hacer ninguna pregunta/);
    vi.unstubAllEnvs();
  });

  it('shows each choice plainly once the id is scrubbed', () => {
    vi.stubEnv('LC_ALL', 'en');
    expect(plainForYou('Done.\nape-for-you: launchid English and Spanish')).toBe(
      'Done.\nChosen for you: English and Spanish',
    );
    expect(plainForYou('ape-for-you: launchid Email first // Ready sooner.')).toBe(
      'Chosen for you: Email first — Ready sooner.',
    );
    expect(plainForYou('Nothing chosen.')).toBe('Nothing chosen.');
    vi.stubEnv('LC_ALL', 'es');
    expect(plainForYou('ape-for-you: launchid Inglés')).toBe('Elegido para ti: Inglés');
    expect(plainForYou('ape-for-you: launchid Inglés // Lanzas antes.')).toBe(
      'Elegido para ti: Inglés — Lanzas antes.',
    );
    vi.unstubAllEnvs();
  });
});

const chooses = (...choices: string[]): Turn => ({
  events: (launch) => [
    reply(
      ['Done.', ...choices.map((choice) => `ape-for-you: turn=${launch} ${choice}`)].join('\n'),
    ),
    done,
  ],
});

describe('a chat’s choices made for the person', () => {
  it('records them when the turn ends well; a later turn with none keeps them, one with some replaces them', async () => {
    const failed: Turn = {
      events: (launch) => [
        reply(`ape-for-you: turn=${launch} From a failed turn`),
        { type: 'result', is_error: true, result: 'boom' },
      ],
      code: 1,
    };
    const { engine, inputs, ended } = studio([
      chooses('English and Spanish from day one', 'Two weeks ahead'),
      chooses(),
      failed,
      chooses('English only'),
    ]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'brief' });
      await engine.send(chat.id, 'Write the brief.');
      await ended(chat.id);
      expect(inputs[0]).toContain('ape-for-you: turn=<launch-id> <your choice>');
      expect(inputs[0]).toContain('Aim to ask no questions at all.');
      const first = engine.get(chat.id) as Chat;
      expect(first.chosen).toMatchObject({
        items: [{ choice: 'English and Spanish from day one' }, { choice: 'Two weeks ahead' }],
        turn: first.messages.find((m) => m.from === 'you')?.turn?.id,
      });
      expect(first.messages.findLast((m) => m.from === 'agent')?.text).toBe(
        'Done.\nChosen for you: English and Spanish from day one\nChosen for you: Two weeks ahead',
      );
      expect(chatSchema.parse(engine.store.get(chat.id)).chosen).toEqual(first.chosen);
      const kept = first.chosen;

      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.chosen).toEqual(kept);
      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.chosen).toEqual(kept);

      await engine.send(chat.id, 'Only English.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.chosen?.items).toEqual([{ choice: 'English only' }]);
    } finally {
      await engine.shutdown();
    }
  });

  it('stays kept through a turn that lists none, and a stopped turn leaves it alone', async () => {
    const stopped: Turn = {
      events: (launch) => [reply(`ape-for-you: turn=${launch} From a stopped turn`)],
      hold: true,
    };
    const { engine, ended } = studio([chooses('English only'), chooses(), stopped]);
    try {
      const chat = await engine.create({ work: 'loop', page: 'brief' });
      await engine.send(chat.id, 'Write the brief.');
      await ended(chat.id);
      const turn = engine.get(chat.id)?.chosen?.turn as string;
      const keep = chatRoutes(engine).find((r) => r.path === '/api/chats/:id/chosen/keep');
      expect(
        await keep?.handle({
          params: { id: chat.id },
          body: async () => ({ turn }),
        } as unknown as UiRequest),
      ).toEqual({ status: 200, body: { ok: true } });
      const kept = engine.store.get(chat.id)?.chosen;
      expect(kept).toMatchObject({ items: [{ choice: 'English only' }], turn, kept: true });

      await engine.send(chat.id, 'Go on.');
      await ended(chat.id);
      expect(engine.get(chat.id)?.chosen).toEqual(kept);

      await engine.send(chat.id, 'Go.');
      await vi.waitFor(() =>
        expect(engine.get(chat.id)?.messages.at(-1)?.text).toBe(
          'Chosen for you: From a stopped turn',
        ),
      );
      await engine.stop(chat.id);
      await ended(chat.id);
      expect(engine.get(chat.id)?.messages.some((m) => m.end?.stopped)).toBe(true);
      expect(engine.get(chat.id)?.chosen).toEqual(kept);
    } finally {
      await engine.shutdown();
    }
  });

  it.each(['guide', 'review'])(
    'is neither taught nor recorded on %s, a level that never chooses for the person',
    async (level) => {
      const { engine, inputs, ended } = studio([chooses('English only')], level);
      try {
        const chat = await engine.create({ work: 'loop', page: 'brief' });
        await engine.send(chat.id, 'Write the brief.');
        await ended(chat.id);
        expect(inputs[0]).toContain('ape-ask: turn=<launch-id>');
        expect(inputs[0]).not.toContain('ape-for-you');
        expect(inputs[0]).not.toContain('The person chose Autopilot');
        expect(engine.get(chat.id)?.chosen).toBeUndefined();
      } finally {
        await engine.shutdown();
      }
    },
  );
});

describe('Keep them', () => {
  const at = '2026-12-10T06:00:00.000Z';
  const fakeEngine = (chat: Chat | null, running = false) => {
    const saveRetry = vi.fn();
    const engine = {
      get: () => chat,
      active: new Map(running && chat ? [['tree', { chat }]] : []),
      store: { saveRetry },
    } as unknown as ChatEngine;
    const route = chatRoutes(engine).find((r) => r.path === '/api/chats/:id/chosen/keep');
    const post = (body: unknown = { turn: 't1' }) =>
      route?.handle({ params: { id: 'brief' }, body: async () => body } as unknown as UiRequest);
    return { route, post, saveRetry };
  };
  const chat = (extra: Partial<Chat> = {}): Chat => ({
    id: 'brief',
    title: 'brief',
    work: 'loop',
    page: 'brief',
    agent: 'claude',
    state: 'idle',
    messages: [],
    ...extra,
  });
  const chosen = { items: [{ choice: 'English only' }], at, turn: 't1' };

  it('marks the choices the page showed kept, as a builder from the studio page', async () => {
    const current = chat({ chosen: { ...chosen } });
    const { route, post, saveRetry } = fakeEngine(current);
    expect(route).toMatchObject({ method: 'POST', right: 'build', origin: true });
    expect(await post({ turn: 't1' })).toEqual({ status: 200, body: { ok: true } });
    expect(current.chosen?.kept).toBe(true);
    expect(saveRetry).toHaveBeenCalledWith(current);
  });

  it('is refused for another list, with none, while a turn runs, a missing chat or a bad body', async () => {
    const replaced = fakeEngine(chat({ chosen: { ...chosen, turn: 't2' } }));
    expect(await replaced.post({ turn: 't1' })).toMatchObject({ status: 409 });
    const none = fakeEngine(chat());
    expect(await none.post()).toMatchObject({ status: 409 });
    const running = chat({ state: 'running', chosen: { ...chosen } });
    const busy = fakeEngine(running);
    expect(await busy.post()).toMatchObject({ status: 409 });
    expect(running.chosen?.kept).toBeUndefined();
    // A send that is starting holds the chat before its state says running.
    const starting = chat({ chosen: { ...chosen } });
    expect(await fakeEngine(starting, true).post()).toMatchObject({ status: 409 });
    expect(starting.chosen?.kept).toBeUndefined();
    expect(await fakeEngine(null).post()).toMatchObject({ status: 404 });
    const bodies = fakeEngine(chat({ chosen: { ...chosen } }));
    for (const body of [{}, { turn: '' }, { turn: 't1', kept: true }])
      expect(await bodies.post(body)).toMatchObject({ status: 400 });
    for (const engine of [replaced, none, busy, bodies])
      expect(engine.saveRetry).not.toHaveBeenCalled();
  });
});
