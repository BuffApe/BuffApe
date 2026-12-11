import type { AutoChoice, Chat } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentName } from './commands/agent-names.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { autoT } from './commands/ui/autopilot-person.ts';
import type { ChatStore } from './commands/ui/chat/store.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';

vi.mock('./commands/agents-file.ts', async (original) => ({
  ...(await original<typeof import('./commands/agents-file.ts')>()),
  effectiveLevel: () => 'auto',
}));
vi.mock('./commands/ui/autopilot-records.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/autopilot-records.ts')>()),
  readAutoChoices: () => [],
  recordAutoChoice: vi.fn(),
}));
vi.mock('./commands/ui/autopilot-loop.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/autopilot-loop.ts')>()),
  automaticLoop: vi.fn(
    async (): Promise<Partial<AutoChoice>> => ({ step: 'brief', agent: 'codex' }),
  ),
}));

vi.mock('./commands/ui/autopilot-merge.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/autopilot-merge.ts')>()),
  automaticMerge: vi.fn(async () => ({
    ok: true,
    commit: 'abc1234',
    revert: 'git revert -m 1 abc1234',
  })),
}));

afterEach(() => vi.unstubAllEnvs());

describe('agents in the sentences a person reads', () => {
  it('names each agent by its product, and an unknown one as recorded', () => {
    expect(['claude', 'codex', 'opencode', 'vibe'].map(agentName)).toEqual([
      'Claude Code',
      'Codex',
      'OpenCode',
      'Mistral Vibe',
    ]);
    expect(agentName('cursor')).toBe('cursor');
    expect(agentName('someday-agent')).toBe('someday-agent');
    expect(agentName('constructor')).toBe('constructor');
  });

  const note = async (run: Partial<Active>, locale = 'en') => {
    vi.stubEnv('LC_ALL', locale);
    const chat = {
      id: 'brief',
      title: 'brief',
      work: 'planning',
      page: 'brief',
      agent: 'claude',
      state: 'running',
      messages: [],
    } as Chat;
    const store = { checkpoint: vi.fn(), saveRetry: vi.fn() } as unknown as ChatStore;
    await finishAutopilot('/product', { chat, stopped: false, ...run } as Active, store);
    return chat.messages.at(-1)?.text;
  };
  const asked = (count: number) =>
    ({
      launchId: 'ape-x',
      asked: {
        question: 'Q1?',
        questions: Array.from({ length: count }, (_, i) => ({ question: `Q${i + 1}?` })),
        at: new Date().toISOString(),
        turn: 't',
      },
    }) as unknown as Active['selection'];

  it('Autopilot’s note says Autopilot saved the step, and never that the agent chose', async () => {
    expect(await note({})).toBe('Autopilot saved the Brief.');
    expect(await note({}, 'es')).toBe('Autopilot guardó el Resumen.');
  });

  it('Autopilot’s note says the step still needs the person’s answers when the turn asked', async () => {
    expect(await note({ selection: asked(1) })).toBe(
      'Autopilot saved the Brief. It still needs your answer.',
    );
    expect(await note({ selection: asked(3) })).toBe(
      'Autopilot saved the Brief. It still needs your answers to 3 questions.',
    );
    expect(await note({ selection: asked(2) }, 'es')).toBe(
      'Autopilot guardó el Resumen. Aún necesita tus respuestas a 2 preguntas.',
    );
  });

  it('Autopilot’s merge note says Autopilot merged, with its command to undo', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const at = new Date().toISOString();
    const chat = {
      id: 'work',
      title: 'work',
      work: 'coding',
      page: 'work',
      change: 'C-012',
      agent: 'codex',
      state: 'running',
      messages: [{ from: 'system', text: 'Done', at, end: { seconds: 1 } }],
    } as Chat;
    const person = {
      identity: {
        viewer: { name: 'Owner', email: 'owner@example.test', role: 'Owner', rights: 'all' },
      },
      hosted: true,
    };
    const store = { checkpoint: vi.fn(), saveRetry: vi.fn() } as unknown as ChatStore;
    await finishAutopilot('/product', { chat, stopped: false, person } as Active, store);
    expect(chat.messages.at(-1)?.text).toBe(
      'Autopilot merged C-012. To undo, copy: git revert -m 1 abc1234',
    );
    expect(autoT('auto.merged', { change: 'C-012', command: 'x' })).toContain('Autopilot merged');
  });
});
