import { resolve } from 'node:path';
import type { SessionUpdate } from '@agentclientprotocol/sdk';
import type { Chat } from '@buffcore/contracts/workbench';
import { describe, expect, it, vi } from 'vitest';
import type { BridgeLine } from './commands/ui/chat/acp/lines.ts';
import { createUpdates } from './commands/ui/chat/acp/updates.ts';
import { parseAcpLine } from './commands/ui/chat/parse-acp.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { opencodeAdapter } from './commands/ui/chat/parse-opencode.ts';
import { applyEvent, type ChatStore } from './commands/ui/chat/store.ts';
import { reserveTurn } from './commands/ui/chat/turn-reserve.ts';
import { todoSteps } from './commands/ui/chat/turn-steps.ts';

vi.mock('./commands/ui/chat/orphans.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/chat/orphans.ts')>()),
  treeBusy: async () => false,
}));

// The chat's progress bar fills by the agent's own plan: finished steps of all of them, from each
// agent's to-do list. Without a list there are no steps, and the bar shows no number.
const todos = [
  { content: 'Read the brief', status: 'completed' },
  { content: 'Add the screen', status: 'in_progress' },
  { content: 'Run the checks', status: 'pending' },
  { content: 'Old idea', status: 'cancelled' },
];

describe("an agent's plan as the chat's steps", () => {
  it('counts finished items of the live ones, and nothing for an empty or unreadable list', () => {
    expect(todoSteps(todos)).toEqual([{ kind: 'steps', done: 1, total: 3 }]);
    expect(todoSteps([{ text: 'a', completed: true }, { text: 'b' }])).toEqual([
      { kind: 'steps', done: 1, total: 2 },
    ]);
    expect(todoSteps([])).toEqual([]);
    expect(todoSteps('nonsense')).toEqual([]);
    expect(todoSteps([{ status: 'cancelled' }])).toEqual([]);
  });

  it("reads Claude's to-do list and names its web calls", () => {
    const assistant = (block: object) =>
      claudeAdapter().parse(
        JSON.stringify({
          type: 'assistant',
          message: { content: [{ type: 'tool_use', ...block }] },
        }),
      );
    expect(assistant({ id: 't1', name: 'TodoWrite', input: { todos } })).toContainEqual({
      kind: 'steps',
      done: 1,
      total: 3,
    });
    expect(
      assistant({ id: 't2', name: 'WebFetch', input: { url: 'https://example.test/a' } }),
    ).toContainEqual(expect.objectContaining({ kind: 'tool', verb: 'fetch' }));
    expect(
      assistant({ id: 't3', name: 'WebSearch', input: { query: 'zod v4 enums' } })[0],
    ).toMatchObject({ kind: 'tool', verb: 'fetch', target: 'zod v4 enums' });
  });

  it("reads Codex's to-do list and its web search", () => {
    const codex = codexAdapter();
    const line = (type: string, item: object) => codex.parse(JSON.stringify({ type, item }));
    const items = [
      { text: 'a', completed: true },
      { text: 'b', completed: true },
      { text: 'c', completed: false },
    ];
    expect(line('item.updated', { id: 'p', type: 'todo_list', items })).toEqual([
      { kind: 'steps', done: 2, total: 3 },
    ]);
    expect(
      line('item.started', { id: 'w', type: 'web_search', query: 'expo 58' })[0],
    ).toMatchObject({ kind: 'tool', verb: 'fetch' });
  });

  it("reads OpenCode's to-do list", () => {
    const events = opencodeAdapter().parse(
      JSON.stringify({
        type: 'tool_use',
        part: { tool: 'todowrite', callID: 'c1', state: { status: 'completed', input: { todos } } },
      }),
    );
    expect(events).toContainEqual({ kind: 'steps', done: 1, total: 3 });
  });

  it("reads an ACP agent's plan through the bridge, and refuses counts that don't add up", () => {
    const lines: BridgeLine[] = [];
    const out = createUpdates(resolve('acp-project'), (line) => lines.push(line));
    const plan = (statuses: string[]): SessionUpdate =>
      ({
        sessionUpdate: 'plan',
        entries: statuses.map((status) => ({ content: status, priority: 'medium', status })),
      }) as SessionUpdate;
    out.update(plan(['completed', 'completed', 'in_progress', 'pending']));
    out.update(plan([]));
    out.flush();
    const steps = lines.filter((line) => 'steps' in line);
    expect(steps).toEqual([{ steps: { done: 2, total: 4 } }]);
    expect(parseAcpLine(JSON.stringify(steps[0]))).toEqual([{ kind: 'steps', done: 2, total: 4 }]);
    for (const wrong of [
      { done: 5, total: 4 },
      { done: 1, total: 0 },
      { done: -1, total: 2 },
      { done: 1.5, total: 2 },
    ])
      expect(parseAcpLine(JSON.stringify({ steps: wrong })), JSON.stringify(wrong)).toEqual([]);
  });

  it('keeps the latest plan on the chat, never more done than there are steps', () => {
    const chat = { id: 'c1', messages: [] } as unknown as Chat;
    applyEvent(chat, { kind: 'steps', done: 1, total: 3 });
    expect(chat.steps).toEqual({ done: 1, total: 3 });
    applyEvent(chat, { kind: 'steps', done: 3, total: 3 });
    expect(chat.steps).toEqual({ done: 3, total: 3 });
  });

  it("starts each turn with no steps: the bar never shows the last turn's plan", async () => {
    const chat = {
      id: 'c1',
      work: 'design',
      messages: [],
      state: 'idle',
      steps: { done: 2, total: 3 },
    } as unknown as Chat;
    const store = { get: () => chat, saveRetry: vi.fn() } as unknown as ChatStore;
    const run = await reserveTurn(resolve('p'), store, new Map(), 'c1', 'go on', false, false);
    if (!run) throw new Error('the turn was not reserved');
    expect(run.chat.state).toBe('running');
    expect(chat.steps).toBeUndefined();
  });
});
