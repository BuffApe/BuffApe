import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { type Chat, readTurnChoice } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { UiRequest } from './commands/ui/routes.ts';

const sandbox = resolve('.ape/m14b-metadata');
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});
const valid = {
  agent: 'claude',
  started: true,
  model: { requested: 'auto', used: 'haiku', source: 'auto' },
  effort: { requested: 'high', used: 'high', source: 'fixed' },
};
const cases = [
  { name: 'non-object', value: 'invalid' },
  { name: 'wrong types', value: { ...valid, started: 'yes' } },
  {
    name: 'unsupported source',
    value: { ...valid, model: { ...valid.model, source: 'confirmed' } },
  },
  { name: 'extra top-level keys', value: { ...valid, invented: 'value' } },
  { name: 'extra field keys', value: { ...valid, model: { ...valid.model, invented: 'value' } } },
  { name: 'extra report keys', value: { ...valid, reports: [{ model: 'haiku', invented: true }] } },
  { name: 'null', value: null },
  ...['id', 'agent', 'reason'].map((key) => ({
    name: `1 MB ${key}`,
    value: { ...valid, [key]: 'a'.repeat(1024 * 1024) },
  })),
  ...(['model', 'effort'] as const).flatMap((field) =>
    ['requested', 'used', 'source'].map((key) => ({
      name: `1 MB ${field}.${key}`,
      value: { ...valid, [field]: { ...valid[field], [key]: 'a'.repeat(1024 * 1024) } },
    })),
  ),
];

it.each(cases)(
  '$name metadata is unreported without hiding a chat or breaking studio GET',
  async ({ value }) => {
    const root = await mkdtemp(join(sandbox, 'chat-'));
    const engine = new ChatEngine(root, { start: vi.fn(), detect: async () => [] });
    try {
      await engine.ready;
      const chat = engine.store.create({ work: 'design', page: 'brand' }, 'claude');
      const messages = [
        { from: 'you', text: 'Keep this message', at: '2026-11-17T12:00:00Z', turn: value },
        { from: 'agent', text: 'Keep the reply', at: '2026-11-17T12:00:01Z' },
      ];
      await writeFile(
        join(root, '.ape/chats', chat.id, 'chat.json'),
        JSON.stringify({ ...chat, messages }),
      );
      const loaded = engine.get(chat.id) as Chat;
      expect(loaded).toMatchObject({ id: chat.id, title: chat.title, agent: 'claude' });
      expect(loaded.messages.map((message) => message.text)).toEqual([
        'Keep this message',
        'Keep the reply',
      ]);
      expect(loaded.messages[0]?.turn).toBeUndefined();
      expect(readTurnChoice(loaded.messages[0] ?? {}).model.source).toBe('unreported');
      expect(engine.all().map((entry) => entry.id)).toContain(chat.id);
      const route = chatRoutes(engine).find(
        (entry) => entry.method === 'GET' && entry.path === '/api/chats/:id',
      );
      const response = await route?.handle({ params: { id: chat.id } } as unknown as UiRequest);
      expect(response).toMatchObject({
        status: 200,
        body: { id: chat.id, messages: loaded.messages },
      });
      const corrupt = {
        ...loaded,
        messages: [{ ...loaded.messages[0], turn: value }],
      } as unknown as Chat;
      expect(() => engine.store.save(corrupt)).toThrow();
    } finally {
      await engine.shutdown();
    }
  },
);
