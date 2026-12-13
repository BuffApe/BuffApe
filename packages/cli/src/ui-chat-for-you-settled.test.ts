import {
  type Chat,
  type ChosenItem,
  chatSchema,
  MAX_CHOICES,
  MAX_SETTLED,
  persistedChatSchema,
} from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { endChosen, forYouReporter } from './commands/ui/chat/for-you-lines.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { done, reply, studio, type Turn } from './test/channel-studio.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(clearProducts);

const chat = (): Chat => ({
  id: 'brief',
  title: 'brief',
  work: 'loop',
  page: 'brief',
  agent: 'claude',
  state: 'idle',
  messages: [],
});

/** Choices as a turn lists them, each without a line on why. */
const items = (choices: readonly string[]): ChosenItem[] => choices.map((choice) => ({ choice }));

/** A turn lists these choices; the person keeps the list. */
const listAndKeep = (current: Chat, choices: string[], turn: string) => {
  endChosen(current, items(choices), turn, false);
  if (current.chosen) current.chosen.kept = true;
};

describe('a choice the person settled is never asked again', () => {
  it('drops a kept choice listed again, even with other spaces around it', () => {
    const current = chat();
    listAndKeep(current, ['Weekly digest', 'Dark mode first'], 't1');
    const kept = current.chosen;
    endChosen(current, items(['  Weekly digest', 'Dark mode first  ']), 't2', false);
    expect(current.chosen).toBe(kept);
    expect(current.chosen).toMatchObject({ turn: 't1', kept: true });
  });

  it('keeps only the new choices of a mixed list, and remembers the settled ones', () => {
    const current = chat();
    listAndKeep(current, ['Weekly digest', 'Dark mode first'], 't1');
    endChosen(current, items(['Weekly digest', 'Prices in euros', 'Dark mode first']), 't2', false);
    expect(current.chosen).toMatchObject({
      items: items(['Prices in euros']),
      turn: 't2',
      settled: ['Weekly digest', 'Dark mode first'],
    });
    expect(current.chosen?.kept).toBeUndefined();
    expect(chatSchema.parse(current).chosen).toEqual(current.chosen);
  });

  it('remembers across turns: A and B kept, C kept, then A, B, C and D shows only D', () => {
    const current = chat();
    listAndKeep(current, ['A', 'B'], 't1');
    listAndKeep(current, ['C'], 't2');
    endChosen(current, items(['A', 'B', 'C', 'D']), 't3', false);
    expect(current.chosen).toMatchObject({
      items: items(['D']),
      turn: 't3',
      settled: ['A', 'B', 'C'],
    });
  });

  it('settles nothing the person has not kept: an unkept list is replaced as before', () => {
    const current = chat();
    endChosen(current, items(['A', 'B']), 't1', false);
    endChosen(current, items(['A', 'C']), 't2', false);
    expect(current.chosen).toMatchObject({ items: items(['A', 'C']), turn: 't2' });
    expect(current.chosen?.settled).toBeUndefined();
  });

  it('remembers at most the newest settled choices, within the schema', () => {
    const current = chat();
    for (let i = 0; i < MAX_SETTLED + 10; i++) listAndKeep(current, [`Choice ${i}`], `t${i}`);
    endChosen(current, items(['Choice 0', 'Choice 59', 'Fresh']), 'last', false);
    const settled = current.chosen?.settled ?? [];
    expect(settled).toHaveLength(MAX_SETTLED);
    expect(settled[0]).toBe('Choice 10');
    expect(settled.at(-1)).toBe('Choice 59');
    // The oldest fell out of the history, so it may be asked again; the newest never is.
    expect(current.chosen?.items).toEqual(items(['Choice 0', 'Fresh']));
    expect(chatSchema.parse(current).chosen).toEqual(current.chosen);
  });

  it('shows a new choice listed after all seven kept ones again', () => {
    const current = chat();
    const seven = Array.from({ length: MAX_CHOICES }, (_, i) => `Kept ${i}`);
    listAndKeep(current, seven, 't1');
    const launchId = 'ape-0123456789abcdef0123456789abcdef';
    const selection: { launchId: string; forYou?: boolean; chosen?: ChosenItem[] } = {
      launchId,
      forYou: true,
    };
    const line = (choice: string) => `ape-for-you: turn=${launchId} ${choice}`;
    forYouReporter(selection)([...seven, 'Prices in euros'].map(line).join('\n'));
    endChosen(current, selection.chosen, 't2', false);
    expect(current.chosen).toMatchObject({ items: items(['Prices in euros']), turn: 't2' });
  });

  it('keeps at most seven new choices once the settled ones drop', () => {
    const current = chat();
    listAndKeep(current, ['A'], 't1');
    const listed = ['A', ...Array.from({ length: MAX_CHOICES + 2 }, (_, i) => `New ${i}`)];
    endChosen(current, items(listed), 't2', false);
    expect(current.chosen?.items).toEqual(
      items(Array.from({ length: MAX_CHOICES }, (_, i) => `New ${i}`)),
    );
    expect(chatSchema.parse(current).chosen).toEqual(current.chosen);
  });

  it('reads a stored chat from before the history, and one that kept each choice as its words', () => {
    const at = '2026-12-10T06:00:00.000Z';
    const old = { ...chat(), chosen: { items: [{ choice: 'A' }], at, turn: 't1' } };
    expect(chatSchema.parse(old).chosen).toEqual(old.chosen);
    const words = { ...chat(), chosen: { items: ['A'], at, turn: 't1', settled: ['B'] } };
    expect(persistedChatSchema.parse(words).chosen).toEqual({
      items: [{ choice: 'A' }],
      at,
      turn: 't1',
      settled: ['B'],
    });
    // The studio's own answers carry each choice with its line on why, never bare words.
    expect(chatSchema.safeParse(words).success).toBe(false);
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

describe('Keep, then a turn that lists the kept choices again', () => {
  it('leaves the chat’s choices kept, so the card asks nothing', async () => {
    const { engine, ended } = studio([
      chooses('Weekly digest', 'Dark mode first'),
      chooses('Weekly digest', 'Dark mode first'),
      chooses('Dark mode first', 'Prices in euros'),
    ]);
    try {
      const created = await engine.create({ work: 'loop', page: 'brief' });
      await engine.send(created.id, 'Write the brief.');
      await ended(created.id);
      const turn = engine.get(created.id)?.chosen?.turn as string;
      const keep = chatRoutes(engine).find((r) => r.path === '/api/chats/:id/chosen/keep');
      expect(
        await keep?.handle({
          params: { id: created.id },
          body: async () => ({ turn }),
        } as unknown as UiRequest),
      ).toEqual({ status: 200, body: { ok: true } });
      const kept = engine.store.get(created.id)?.chosen;

      await engine.send(created.id, 'Go on.');
      await ended(created.id);
      expect(engine.get(created.id)?.chosen).toEqual(kept);
      expect(engine.store.get(created.id)?.chosen).toMatchObject({ turn, kept: true });

      await engine.send(created.id, 'Go on.');
      await ended(created.id);
      expect(engine.get(created.id)?.chosen).toMatchObject({
        items: items(['Prices in euros']),
        settled: ['Weekly digest', 'Dark mode first'],
      });
    } finally {
      await engine.shutdown();
    }
  });
});
