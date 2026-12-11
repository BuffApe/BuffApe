import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { openAcpTurn, studioRepo } from './commands/ui/chat/acp-launch.ts';
import { product, setUp, tearDown } from './test/acp-engine-fixture.ts';

beforeAll(setUp);
afterAll(tearDown);

const NOT_YET =
  'This agent isn’t on Autopilot yet; pick Claude Code, Codex or OpenCode for Autopilot.';
const texts = (chat: { messages: { text?: string }[] }) => chat.messages.map((m) => m.text);

describe('agents other than Claude Code, Codex and OpenCode are not on Autopilot yet', {
  timeout: 30_000,
}, () => {
  it('a chat on Autopilot runs the agent at Review, and says so once', async () => {
    vi.stubEnv('LANG', 'en');
    const root = await product({ level: 'auto' });
    const chat = { agent: 'copilot', work: 'design', messages: [] as { text?: string }[] };
    const run = { chat, tree: root, contained: true } as never;
    const acp = await openAcpTurn(run, root, await studioRepo(root), () => {});
    try {
      expect(acp.level()).toBe('review');
      expect(texts(chat)).toEqual(['This agent runs at Review: it isn’t on Autopilot yet.']);
    } finally {
      acp.close();
    }
  });

  it('the Autopilot loop doesn’t run for one, and runs as before for the three', async () => {
    vi.stubEnv('LANG', 'en');
    const root = await product({ level: 'auto', added: ['copilot'] });
    const store = { checkpoint: vi.fn(), saveRetry: vi.fn() };
    const runOf = (agent: string) => ({
      chat: { agent, work: 'validation', change: 'C-001', messages: [] as { text?: string }[] },
      stopped: false,
    });
    const acp = runOf('copilot');
    expect(finishAutopilot(root, acp as never, store as never)).toBeUndefined();
    expect(texts(acp.chat)).toEqual([NOT_YET]);
    expect(store.checkpoint).toHaveBeenCalledWith(acp.chat);
    for (const agent of ['claude', 'codex', 'opencode']) {
      const direct = runOf(agent);
      // A validation turn in a change ends here before and after: nothing said, nothing kept.
      expect(finishAutopilot(root, direct as never, store as never)).toBeUndefined();
      expect(texts(direct.chat)).toEqual([]);
    }
    expect(store.checkpoint).toHaveBeenCalledTimes(1);
  });
});
