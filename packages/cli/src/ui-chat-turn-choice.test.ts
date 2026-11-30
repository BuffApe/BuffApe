import { mkdir, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { AgentsFile, Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ChatStore } from './commands/ui/chat/store.ts';
import { choiceEngine } from './test/choice-engine.ts';

const sandbox = resolve('.ape/m14b-turn-tests');
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});
const field = (requested: string | null, used: string | null, source: string) => ({
  requested,
  used,
  source,
});
const variants = [
  {
    name: 'fixed',
    model: 'gpt-6.1-sol',
    effort: 'high',
    report: undefined,
    expectedModel: field('gpt-6.1-sol', 'gpt-6.1-sol', 'fixed'),
    expectedEffort: field('high', 'high', 'fixed'),
  },
  {
    name: 'Auto with report',
    model: 'auto',
    effort: 'auto',
    report: 'ape-choice: model=gpt-6.1-sol effort=high',
    expectedModel: field('auto', 'gpt-6.1-sol', 'auto'),
    expectedEffort: field('auto', 'high', 'auto'),
  },
  {
    name: 'Auto without report',
    model: 'auto',
    effort: 'auto',
    report: undefined,
    expectedModel: field('auto', null, 'unreported'),
    expectedEffort: field('auto', null, 'unreported'),
  },
  {
    name: 'mixed',
    model: 'gpt-6.1-sol',
    effort: 'auto',
    report: 'ape-choice: effort=low',
    expectedModel: field('gpt-6.1-sol', 'gpt-6.1-sol', 'fixed'),
    expectedEffort: field('auto', 'low', 'auto'),
  },
  {
    name: 'default',
    model: undefined,
    effort: undefined,
    report: undefined,
    expectedModel: field(null, null, 'default'),
    expectedEffort: field(null, null, 'default'),
  },
  {
    name: 'model Auto effort fixed',
    model: 'auto',
    effort: 'high',
    report: 'ape-choice: model=gpt-6.1-sol',
    expectedModel: field('auto', 'gpt-6.1-sol', 'auto'),
    expectedEffort: field('high', 'high', 'fixed'),
  },
] as const;

it.each(variants)(
  '$name records at start, updates safely and persists a complete non-Opus turn',
  async (scenario) => {
    const f = await choiceEngine(sandbox, {
      model: { ...(scenario.model ? { design: scenario.model } : {}), tests: 'gpt-6.1-sol' },
      effort: scenario.effort ? { design: scenario.effort } : undefined,
    });
    try {
      await f.engine.send(f.chat.id, 'Check without Opus');
      const started = f.engine.get(f.chat.id)?.messages.find((m) => m.from === 'you')?.turn;
      expect(started).toMatchObject({ agent: 'codex', started: true });
      if (scenario.model === 'auto')
        expect(started?.model).toEqual(field('auto', null, 'unreported'));
      if (scenario.report) f.text(scenario.report);
      await f.done();
      const saved = new ChatStore(f.root).get(f.chat.id) as Chat;
      expect(saved.messages.find((m) => m.from === 'you')?.turn).toEqual({
        id: started?.id,
        agent: 'codex',
        started: true,
        model: scenario.expectedModel,
        effort: scenario.expectedEffort,
        ...(scenario.report
          ? {
              reports: [
                {
                  ...(scenario.model === 'auto' ? { model: scenario.expectedModel.used } : {}),
                  ...(scenario.effort === 'auto' ? { effort: scenario.expectedEffort.used } : {}),
                },
              ],
            }
          : {}),
      });
      const disk = JSON.parse(
        await readFile(join(f.root, '.ape/chats', f.chat.id, 'chat.json'), 'utf8'),
      );
      expect(disk.messages[0].turn).toEqual(saved.messages[0]?.turn);
      const args = f.start.mock.calls[0]?.[0].args ?? [];
      expect(args).not.toContain('opus');
      if (scenario.model === 'auto') expect(args).not.toContain('-m');
      await vi.waitFor(() => expect(f.inputs.length).toBe(1));
      expect(f.inputs[0]?.includes('ape-choice:')).toBe(
        scenario.model === 'auto' || scenario.effort === 'auto',
      );
      if (scenario.model === 'auto' || scenario.effort === 'auto')
        expect(f.inputs[0]).toContain('ape-choice: turn=<launch-id>');
    } finally {
      await f.close();
    }
  },
  30_000,
);

it.each([undefined, 'auto', 'model-1'] as const)(
  'OpenCode honestly records %s without flags or a fabricated used value',
  async (model) => {
    const f = await choiceEngine(sandbox, {
      default: 'opencode',
      model: model ? { design: model } : undefined,
      effort: model ? { design: model === 'auto' ? 'auto' : 'high' } : undefined,
    });
    try {
      await f.engine.send(f.chat.id, 'Continue');
      f.text('ape-choice: model=model-1 effort=high', 'opencode');
      expect(f.engine.get(f.chat.id)?.messages[0]?.turn).toMatchObject({
        started: true,
        model: field(model ?? null, null, model === 'auto' ? 'unreported' : 'default'),
        effort: field(
          model ? (model === 'auto' ? 'auto' : 'high') : null,
          null,
          model === 'auto' ? 'unreported' : 'default',
        ),
      });
      expect(f.start.mock.calls[0]?.[0].args).not.toContain('--model');
      expect(f.start.mock.calls[0]?.[0].args).not.toContain('--effort');
    } finally {
      await f.close();
    }
  },
);

it('a resume reads new settings without rewriting the original turn record', async () => {
  const f = await choiceEngine(sandbox, {
    model: { design: 'gpt-6.1-sol' },
    effort: { design: 'high' },
  });
  try {
    await f.engine.send(f.chat.id, 'First');
    await f.done();
    const previous = f.engine.get(f.chat.id) as Chat;
    const record = structuredClone(previous.messages[0]?.turn);
    previous.session = 'session-1';
    f.engine.store.saveRetry(previous);
    await f.save({ model: { design: 'other-model' }, effort: { design: 'low' } });
    await f.engine.send(f.chat.id, 'Resume');
    expect(f.start.mock.calls.at(-1)?.[0].args).toContain('session-1');
    const turns = f.engine
      .get(f.chat.id)
      ?.messages.filter((m) => m.turn)
      .map((m) => m.turn);
    expect(turns?.[0]).toEqual(record);
    expect(turns?.[1]?.id).not.toBe(record?.id);
    expect(turns?.[1]?.model).toEqual(field('other-model', 'other-model', 'fixed'));
    await f.done();
    expect(new ChatStore(f.root).get(f.chat.id)?.messages[0]?.turn).toEqual(record);
  } finally {
    await f.close();
  }
});

it('a resumed Auto turn gets a fresh private id and ignores the previous launch report', async () => {
  const f = await choiceEngine(sandbox, {
    model: { design: 'auto', tests: 'gpt-6.1-sol' },
    effort: { design: 'auto' },
  });
  try {
    await f.engine.send(f.chat.id, 'First');
    const previousId = f.launchId();
    expect(previousId).toMatch(/^ape-[a-f0-9]{32}$/);
    f.text('ape-choice: model=gpt-6.1-sol effort=high');
    await f.done();
    const previous = f.engine.get(f.chat.id) as Chat;
    const original = structuredClone(previous.messages[0]?.turn);
    previous.session = 'session-1';
    f.engine.store.saveRetry(previous);
    await f.engine.send(f.chat.id, 'Resume');
    expect(f.launchId()).toMatch(/^ape-[a-f0-9]{32}$/);
    expect(f.launchId()).not.toBe(previousId);
    f.text(`ape-choice: turn=${previousId} model=gpt-6.1-sol effort=high`);
    const record = f.engine.get(f.chat.id)?.messages.findLast((m) => m.turn)?.turn;
    expect(record?.model.source).toBe('unreported');
    expect(record?.reports).toBeUndefined();
    f.text('ape-choice: model=gpt-6.1-sol effort=high');
    expect(record?.model.source).toBe('auto');
    expect(f.engine.get(f.chat.id)?.messages[0]?.turn).toEqual(original);
    await f.done();
  } finally {
    await f.close();
  }
});

it.each(['0.166.0', undefined])(
  'Codex %s refuses max with a did-not-start record and no fallback',
  async (version) => {
    const f = await choiceEngine(sandbox, { effort: { design: 'max' } }, [
      { id: 'codex', state: 'ready', version },
    ]);
    try {
      await f.engine.send(f.chat.id, 'Start');
      expect(f.start).not.toHaveBeenCalled();
      expect(new ChatStore(f.root).get(f.chat.id)?.messages[0]?.turn).toEqual({
        id: expect.any(String),
        agent: 'codex',
        started: false,
        model: field(null, null, 'unreported'),
        effort: field('max', null, 'unreported'),
        reason: version ? 'choices.codexMax' : 'choices.versionUnknown',
      });
    } finally {
      await f.close();
    }
  },
);

it('a signed-out takeover keeps the requested model and separate records for both launches', async () => {
  const f = await choiceEngine(
    sandbox,
    {
      default: 'claude',
      work: { design: 'codex' },
      model: { design: 'gpt-6.1-sol' },
      effort: { design: 'high' },
    },
    [
      { id: 'codex', state: 'ready', version: '0.167.0' },
      { id: 'claude', state: 'ready', version: '2.1.41' },
    ],
  );
  try {
    await f.engine.send(f.chat.id, 'Start');
    const first = structuredClone(f.engine.get(f.chat.id)?.messages[0]?.turn);
    f.children[0]?.stdout?.emit(
      'data',
      Buffer.from(`${JSON.stringify({ type: 'error', message: '401 unauthorized' })}\n`),
    );
    f.children[0]?.emit('close', 1);
    await vi.waitFor(() => expect(f.start).toHaveBeenCalledTimes(2));
    const records = f.engine
      .get(f.chat.id)
      ?.messages.filter((m) => m.turn)
      .map((m) => m.turn);
    expect(records?.[0]).toEqual(first);
    expect(records?.[1]?.id).not.toBe(first?.id);
    expect(records?.[1]).toMatchObject({
      agent: 'claude',
      started: true,
      model: field('gpt-6.1-sol', null, 'default'),
      effort: field('high', 'high', 'fixed'),
    });
    expect(f.start.mock.calls[1]?.[0].args).not.toContain('gpt-6.1-sol');
  } finally {
    await f.close();
  }
});

it('a takeover launch ignores the first launch id and records nothing from it', async () => {
  const f = await choiceEngine(
    sandbox,
    {
      default: 'claude',
      work: { design: 'codex' },
      model: { design: 'auto' },
      effort: { design: 'auto' },
    },
    [
      { id: 'codex', state: 'ready', version: '0.167.0' },
      { id: 'claude', state: 'ready', version: '2.1.41' },
    ],
  );
  try {
    await f.engine.send(f.chat.id, 'Start');
    const firstId = f.launchId();
    expect(firstId).toMatch(/^ape-[a-f0-9]{32}$/);
    f.children[0]?.stdout?.emit(
      'data',
      Buffer.from(`${JSON.stringify({ type: 'error', message: '401 unauthorized' })}
`),
    );
    f.children[0]?.emit('close', 1);
    await vi.waitFor(() => expect(f.start).toHaveBeenCalledTimes(2));
    expect(f.launchId()).toMatch(/^ape-[a-f0-9]{32}$/);
    expect(f.launchId()).not.toBe(firstId);
    f.text(`ape-choice: turn=${firstId} model=gpt-6.1-sol effort=high`, 'claude');
    const record = f.engine.get(f.chat.id)?.messages.findLast((m) => m.turn)?.turn;
    expect(record?.model.source).toBe('unreported');
    expect(record?.effort.source).toBe('unreported');
    expect(record?.reports).toBeUndefined();
  } finally {
    await f.close();
  }
});

it('tool output, stderr and unsupported reply values do not supply Auto evidence', async () => {
  const settings: Partial<AgentsFile> = {
    model: { design: 'auto', tests: 'gpt-6.1-sol' },
    effort: { design: 'auto' },
  };
  const f = await choiceEngine(sandbox, settings);
  try {
    await f.engine.send(f.chat.id, 'Start');
    f.children[0]?.stderr?.emit('data', Buffer.from('ape-choice: model=gpt-6.1-sol effort=high\n'));
    f.children[0]?.stdout?.emit(
      'data',
      Buffer.from(
        `${JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', text: 'ape-choice: model=gpt-6.1-sol effort=high' } })}\n`,
      ),
    );
    f.text('ape-choice: model=outside-list effort=high');
    expect(f.engine.get(f.chat.id)?.messages[0]?.turn).toMatchObject({
      model: field('auto', null, 'unreported'),
      effort: field('auto', null, 'unreported'),
    });
  } finally {
    await f.close();
  }
});
