import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Start } from './commands/ui/runner.ts';
import { initFixtureGit } from './test/fixture-git.ts';

const sandbox = resolve('.ape/sw1b1-planning');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

it.each(
  (['planning', 'loop'] as const).flatMap((work) =>
    [
      'plan/.claude',
      'plan/new folder/deep/.claude',
      'plan/node_modules/a/.claude',
      'plan/x/.Claude',
    ].map((path) => [work, path] as const),
  ),
)('refuses %s before starting or resuming when %s exists', async (work, path) => {
  const root = await mkdtemp(join(sandbox, 'nested-'));
  await writeAgentsFile(root, { default: 'claude', work: {}, level: 'guide' });
  await mkdir(join(root, path), { recursive: true });
  const start = vi.fn<Start>();
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  const chat = await engine.create({ work, page: 'plan' });
  for (const session of [undefined, 'old-session']) {
    chat.session = session;
    engine.store.saveRetry(chat);
    expect(await engine.send(chat.id, 'Update the brief')).toBe(true);
    expect(engine.get(chat.id)?.state).toBe('failed');
    expect(
      engine
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(`Planning can't start while ${path} exists; remove that .claude folder first.`);
    expect(start).not.toHaveBeenCalled();
  }
});

it('checks again if a Claude folder appears after an earlier turn', async () => {
  const root = await mkdtemp(join(sandbox, 'later-'));
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const start = vi.fn<Start>(() => child);
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  const chat = await engine.create({ work: 'loop', page: 'plan' });
  await engine.send(chat.id, 'Write a brief');
  expect(start).toHaveBeenCalledOnce();
  child.emit('close', 1);
  await mkdir(join(root, 'plan/new/.claude'), { recursive: true });
  await engine.send(chat.id, 'Continue');
  expect(start).toHaveBeenCalledOnce();
  expect(
    engine
      .get(chat.id)
      ?.messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toContain('plan/new/.claude');
});

it('refuses Codex as a planning fallback after Claude signs out', async () => {
  const root = await mkdtemp(join(sandbox, 'fallback-'));
  await writeAgentsFile(root, {
    default: 'codex',
    work: { planning: 'claude' },
    level: 'guide',
  });
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const start = vi.fn<Start>(() => child);
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [
      { id: 'claude', state: 'ready' },
      { id: 'codex', state: 'ready' },
    ],
  });
  const chat = await engine.create({ work: 'planning', page: 'plan' });
  await engine.send(chat.id, 'Write a brief');
  // The engine starts the agent after its own async checks and handles its close the same way (U2).
  await vi.waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0));
  child.stdout?.emit('data', '{"type":"result","is_error":true,"errors":["Not logged in"]}\n');
  child.emit('close', 1);
  await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('failed'));
  expect(start).toHaveBeenCalledOnce();
  expect(
    engine
      .get(chat.id)
      ?.messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toBe("Codex can't take planning turns here yet; Claude Code can.");
});

it('follows directory junctions when checking for Claude folders', async () => {
  const root = await mkdtemp(join(sandbox, 'linked-'));
  await mkdir(join(root, 'other/.claude'), { recursive: true });
  await mkdir(join(root, 'plan'));
  await symlink(join(root, 'other'), join(root, 'plan/link'), 'junction');
  expect(() => buildArgs('claude', { work: 'planning', folder: root })).toThrow(
    "Planning can't start while plan/link/.claude exists; remove that .claude folder first.",
  );
});

it('handles directory cycles and ignores a regular file named .claude', async () => {
  const root = await mkdtemp(join(sandbox, 'cycle-'));
  await mkdir(join(root, 'plan'));
  await symlink(join(root, 'plan'), join(root, 'plan/back'), 'junction');
  await writeFile(join(root, 'plan/.claude'), 'plain text');
  const args = buildArgs('claude', { work: 'loop', folder: root });
  expect(args).toContain('dontAsk');
  expect(args).toContain('{"disableAllHooks":true}');
});

it.skipIf(process.platform !== 'win32')(
  'checks Windows folder names without case sensitivity',
  async () => {
    const root = await mkdtemp(join(sandbox, 'case-'));
    await mkdir(join(root, 'plan/.CLAUDE'), { recursive: true });
    expect(() => buildArgs('claude', { work: 'loop', folder: root })).toThrow('plan/.CLAUDE');
  },
);

it.each(['design', 'validation', 'coding', 'tests', 'fixes'] as const)(
  '%s keeps its existing CLI permissions even with a nested Claude folder',
  async (work) => {
    const root = await mkdtemp(join(sandbox, 'other-work-'));
    await mkdir(join(root, 'plan/nested/.claude'), { recursive: true });
    for (const agent of ['claude', 'codex', 'opencode'] as const) {
      const args = buildArgs(agent, { work, folder: root });
      expect(args).not.toContain('dontAsk');
      expect(args).not.toContain('--settings');
      if (agent === 'claude') expect(args).toContain('acceptEdits');
    }
  },
);
