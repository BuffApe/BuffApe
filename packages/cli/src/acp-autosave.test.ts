import { afterAll, beforeAll, expect, it, vi } from 'vitest';
// Before the fixture: change-save-turn.ts must get the stand-in for Autopilot's save below.
import { finishChangeSave } from './commands/ui/chat/change-save-turn.ts';
import { product, setUp, tearDown } from './test/acp-engine-fixture.ts';

/** The agents whose turns Autopilot saved. */
const saved = vi.hoisted(() => [] as string[]);
vi.mock('./commands/ui/autopilot-loop.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/autopilot-loop.ts')>()),
  automaticChangeSave: vi.fn(async (_root: string, _change: string, chat: { agent: string }) => {
    saved.push(chat.agent);
    return { ok: true, commit: 'c'.repeat(40) };
  }),
}));

beforeAll(setUp);
afterAll(tearDown);

const runOf = (agent: string) =>
  ({
    chat: { agent, work: 'coding', change: 'C-001', messages: [] },
    launched: true,
    stopped: false,
  }) as never;

it('saves a coding turn on Autopilot automatically for the three agents only', {
  timeout: 30_000,
}, async () => {
  const root = await product({ level: 'auto', work: { coding: 'copilot' } as never });
  const results = [];
  for (const agent of ['copilot', 'claude', 'codex', 'opencode'])
    results.push(await finishChangeSave(root, runOf(agent), false));
  expect(saved).toEqual(['claude', 'codex', 'opencode']);
  expect(results[0]).not.toHaveProperty('commit');
  for (const result of results.slice(1)) expect(result).toMatchObject({ commit: 'c'.repeat(40) });
  // At Review, none.
  saved.length = 0;
  const review = await product({ level: 'review', work: { coding: 'copilot' } as never });
  for (const agent of ['copilot', 'claude']) await finishChangeSave(review, runOf(agent), false);
  expect(saved).toEqual([]);
});
