import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { type Chat, chatSchema } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { initFixtureGit } from './test/fixture-git.ts';

const sandbox = resolve('.ape/sw1b1-failures');
const windows =
  'windows unelevated restricted-token sandbox cannot enforce deny-read restrictions directly; refusing';
const linux = [
  'bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted',
  'bwrap: Creating new namespace failed: Permission denied',
] as const;
const linuxSentence =
  'Codex’s sandbox can’t start on this Linux computer because the system restricts user namespaces, as Ubuntu 24.04 does by default (see Agents); Claude Code can run the loop meanwhile.';
const recordedLinux =
  '2026-11-05T22:35:40.870001Z ERROR codex_core::session: Failed to create session: failed to load AGENTS.md instructions for environment `local`: fs sandbox helper failed with status exit status: 1: bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted';
const cases = [
  [
    windows,
    'Codex on Windows needs its one-time elevated sandbox setup or Codex inside WSL (see Agents); Claude Code can run the loop meanwhile.',
  ],
  ...linux.map((raw) => [raw, linuxSentence] as const),
  [
    "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.",
    'Codex can’t use the model gpt-6.1-sol with this sign-in; change it in Codex’s settings.',
  ],
  ['Not logged in', 'Codex is not signed in; sign in through its CLI and try again.'],
  ['Rate limit exceeded', 'Codex reached its rate limit; wait and try again.'],
  [
    'Rate limit exceeded; resets at 2026-11-09T20:40:00Z',
    `Codex reached its rate limit; try again after ${new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date('2026-11-09T20:40:00Z'))}.`,
  ],
  ['  Unexpected failure  \nsecond line', 'The agent stopped: Unexpected failure'],
] as const;

it('explains the recorded Codex 0.166 Windows sandbox refusal in one sentence', async () => {
  const raw = await readFile(
    new URL('./fixtures/chat/codex-windows-refusal.txt', import.meta.url),
    'utf8',
  );
  const { child, saved } = await turn();
  child.stderr?.emit('data', Buffer.from(raw));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toBe(cases[0][1]);
});

beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
// A fixed clock, a week before the reset times below: a reset on today's date drops the date by
// design (chat/failure.ts), so these sentences must never depend on the day the tests run.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-11-02T12:00:00Z'));
});
afterAll(() => vi.useRealTimers());
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

/** The engine handles a close asynchronously (U2): wait until the turn has ended. */
async function settle(child: ChildProcess, saved: () => Chat) {
  child.emit('close', 1);
  await vi.waitFor(() => expect(saved().state).not.toBe('running'));
}

async function turn(agent: 'claude' | 'codex' = 'codex') {
  const root = await mkdtemp(join(sandbox, 'product-'));
  await writeAgentsFile(root, { default: agent, work: {}, level: 'guide' });
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const engine = new ChatEngine(root, {
    start: () => child,
    detect: async () => [{ id: agent, state: 'ready' }],
  });
  const chat = await engine.create({ work: agent === 'claude' ? 'loop' : 'design', page: 'plan' });
  await engine.send(chat.id, 'Update plan/brief.md.');
  // The engine starts the agent after its own async checks (U2): emit only once it listens.
  await vi.waitFor(() => expect(child.listenerCount('close')).toBeGreaterThan(0));
  return { root, engine, child, chat, saved: () => engine.store.get(chat.id) as Chat };
}

it('adds an end caption only after an agent launches, including a launched turn that fails', async () => {
  const root = await mkdtemp(join(sandbox, 'launch-'));
  await writeAgentsFile(root, { default: 'codex', work: {}, level: 'guide' });
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const start = vi.fn(() => child);
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'codex', state: 'ready' }],
  });
  try {
    const refused = await engine.create({ work: 'planning', page: 'plan' });
    await engine.send(refused.id, 'Write a plan.');
    const beforeLaunch = engine.store.get(refused.id) as Chat;
    expect(start).not.toHaveBeenCalled();
    expect(beforeLaunch.messages.at(-1)?.text).toContain("Codex can't take planning turns");
    expect(beforeLaunch.messages.some((message) => message.end)).toBe(false);

    const launched = await engine.create({ work: 'design', page: 'prototype' });
    await engine.send(launched.id, 'Draw the prototype.');
    expect(start).toHaveBeenCalledOnce();
    child.stderr?.emit('data', Buffer.from('The agent failed after launch.'));
    const saved = () => engine.store.get(launched.id) as Chat;
    await settle(child, saved);
    expect(saved().messages.at(-1)?.end).toMatchObject({
      seconds: expect.any(Number),
      failed: true,
    });
    expect(saved().messages.filter((message) => message.end)).toHaveLength(1);
  } finally {
    child.emit('close', 1);
    await engine.shutdown();
  }
});

describe('a failed studio turn', () => {
  it('keeps a network failure when stderr also carries an allowed rate event', async () => {
    const { child, saved } = await turn('claude');
    child.stderr?.emit(
      'data',
      Buffer.from(
        JSON.stringify({
          type: 'rate_limit_event',
          rate_limit_info: { status: 'allowed', resetsAt: 1794256800 },
        }),
      ),
    );
    child.stdout?.emit(
      'data',
      Buffer.from(
        JSON.stringify({
          type: 'result',
          is_error: true,
          errors: ['Network connection failed'],
        }),
      ),
    );
    await settle(child, saved);
    expect(saved().messages).toContainEqual(
      expect.objectContaining({
        from: 'system',
        text: 'The agent stopped: Network connection failed',
      }),
    );
    expect(
      saved().messages.some((message) => message.text.includes('reached its rate limit')),
    ).toBe(false);
  });

  it('keeps a structured reset time through the Claude CLI stream', async () => {
    const { child, saved } = await turn('claude');
    const reset = new Date('2026-11-09T20:40:00Z');
    const raw = JSON.stringify({
      type: 'result',
      is_error: true,
      errors: ['Rate limit exceeded'],
      reset_at: reset.getTime() / 1000,
    });
    child.stdout?.emit('data', Buffer.from(raw));
    await settle(child, saved);
    const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(
      reset,
    );
    expect(saved().messages).toContainEqual(
      expect.objectContaining({
        from: 'system',
        text: `Claude Code reached its rate limit; try again after ${when}.`,
        detail: expect.stringContaining('"reset_at":[number]'),
      }),
    );
  });

  it.each(cases)(
    'explains %s once, preserving the original JSON only in detail',
    async (error, sentence) => {
      const { child, saved } = await turn();
      const raw = JSON.stringify({ type: 'turn.failed', error: { message: error } });
      child.stdout?.emit('data', Buffer.from(`${raw}\n${raw}`));
      await settle(child, saved);
      expect(saved().state).toBe('failed');
      const messages = saved().messages.filter(
        (message) => message.from === 'system' && !message.end,
      );
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({ text: sentence, detail: `${raw}\n${raw}` });
      expect(
        chatSchema
          .parse(saved())
          .messages.filter((message) => !message.end)
          .at(-1)?.detail,
      ).toBe(`${raw}\n${raw}`);
      expect(messages[0]?.text).not.toContain('{');
    },
  );

  it.each(cases)('captures stderr even when no JSON events arrive: %s', async (error, sentence) => {
    const { child, saved } = await turn();
    const raw = `\n${error}\n`;
    const bytes = Buffer.from(raw);
    for (let i = 0; i < bytes.length; i += 3) child.stderr?.emit('data', bytes.subarray(i, i + 3));
    await settle(child, saved);
    expect(
      saved()
        .messages.filter((message) => !message.end)
        .at(-1),
    ).toMatchObject({
      text: error.includes('Unexpected failure')
        ? 'The agent stopped. Details has what it said.'
        : sentence,
      detail: raw,
    });
  });

  it('captures a plain stdout error', async () => {
    const { child, saved } = await turn();
    child.stdout?.emit('data', Buffer.from('An unexpected CLI error'));
    await settle(child, saved);
    expect(
      saved()
        .messages.filter((message) => !message.end)
        .at(-1),
    ).toMatchObject({
      text: 'The agent stopped. Details has what it said.',
      detail: 'An unexpected CLI error',
    });
  });

  it('keeps Claude result errors out of the sentence’s JSON envelope', async () => {
    const { child, saved } = await turn('claude');
    const raw = JSON.stringify({
      type: 'result',
      is_error: true,
      errors: ['Not logged in', 'More information'],
    });
    child.stdout?.emit('data', Buffer.from(raw));
    await settle(child, saved);
    expect(
      saved()
        .messages.filter((message) => !message.end)
        .at(-1),
    ).toMatchObject({
      text: 'Claude Code is not signed in; sign in through its CLI and try again.',
      detail: raw,
    });
  });

  it('extracts an error line from JSON on stderr', async () => {
    const { child, saved } = await turn();
    const raw = JSON.stringify({ error: { message: 'Something broke\nMore details' } });
    child.stderr?.emit('data', Buffer.from(raw));
    await settle(child, saved);
    expect(
      saved()
        .messages.filter((message) => !message.end)
        .at(-1),
    ).toMatchObject({
      text: 'The agent stopped: Something broke',
      detail: raw,
    });
  });

  it('keeps stderr warnings from failing a successful turn', async () => {
    const { child, saved } = await turn();
    child.stderr?.emit('data', Buffer.from('Warning: update available'));
    child.stdout?.emit('data', Buffer.from('{"type":"turn.completed"}'));
    child.emit('close', 0);
    expect(saved().state).toBe('idle');
    expect(saved().messages).toHaveLength(2);
    expect(saved().messages.at(-1)?.end).toMatchObject({ seconds: expect.any(Number) });
  });

  it.each([
    [
      windows,
      'Codex en Windows necesita configurar una vez su sandbox elevado o ejecutar Codex dentro de WSL (consulta Agentes); mientras tanto, Claude Code puede ejecutar el ciclo.',
    ],
    ...linux.map((raw) => [
      raw,
      'El sandbox de Codex no puede iniciarse en este equipo Linux porque el sistema restringe los espacios de nombres de usuario, como hace Ubuntu 24.04 de forma predeterminada (consulta Agentes); mientras tanto, Claude Code puede ejecutar el ciclo.',
    ]),
  ])(
    'translates the sandbox summary and retains unmodified CLI text: %s',
    async (raw, sentence) => {
      vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
      const { child, saved } = await turn();
      child.stderr?.emit('data', Buffer.from(raw));
      await settle(child, saved);
      expect(
        saved()
          .messages.filter((message) => !message.end)
          .at(-1),
      ).toMatchObject({
        text: sentence,
        detail: raw,
      });
    },
  );
});

it('recognizes the exact Ubuntu 24.04 Codex 0.166 stderr refusal', async () => {
  const { child, saved } = await turn();
  child.stderr?.emit('data', Buffer.from(recordedLinux));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1),
  ).toMatchObject({
    text: linuxSentence,
    detail: expect.stringContaining('bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted'),
  });
});

it.each(linux)('keeps a Claude failure out of the Codex sandbox classifier: %s', async (raw) => {
  const { child, saved } = await turn('claude');
  child.stderr?.emit('data', Buffer.from(raw));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1),
  ).toMatchObject({
    text: 'The agent stopped. Details has what it said.',
    detail: raw,
  });
});

it.each([
  'Operation not permitted',
  'Permission denied',
  'notbwrap: loopback: Failed RTM_NEWADDR: Operation not permitted',
  'bwrap: another failure\nOperation not permitted',
  'bwrap: another failure\nPermission denied',
])('does not infer a namespace refusal without a matching bwrap line: %s', async (raw) => {
  const { child, saved } = await turn();
  child.stderr?.emit('data', Buffer.from(raw));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1),
  ).toMatchObject({
    text: 'The agent stopped. Details has what it said.',
    detail: raw,
  });
});

it.each([
  'Model not available for this sign-in',
  'model is not supported',
  'The requested model does not exist',
])('does not invent a model name from %s', async (error) => {
  const { child, saved } = await turn();
  child.stderr?.emit('data', Buffer.from(error));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toBe('Codex can’t use the requested model with this sign-in; change it in Codex’s settings.');
});

it.each(['stderr', 'stdout'] as const)(
  'matches a refusal after a stdin banner on %s',
  async (channel) => {
    const { child, saved } = await turn();
    child.stdout?.emit('data', Buffer.from('Reading prompt from stdin...\n'));
    child[channel]?.emit(
      'data',
      Buffer.from(
        channel === 'stdout'
          ? JSON.stringify({ type: 'turn.failed', error: { message: windows } })
          : windows,
      ),
    );
    await settle(child, saved);
    expect(
      saved()
        .messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(cases[0][1]);
  },
);

it.each([
  'unexpected status 500: {"error":{"message":"internal failure"}}',
  '{"message":"unexpected status 500: {"error":{}}"}',
])('never displays embedded JSON from %s', async (error) => {
  const { child, saved } = await turn();
  child.stderr?.emit('data', Buffer.from(error));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toBe('The agent stopped. Details has what it said.');
});

it('caps detail without hiding a later known cause from classification', async () => {
  const { child, saved } = await turn();
  child.stderr?.emit('data', Buffer.from('Diagnostic context. '.repeat(300) + windows));
  await settle(child, saved);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1)?.detail,
  ).toHaveLength(4000);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toBe(cases[0][1]);
});

it.each([
  'api_key=short-credential',
  'Bearer auth-token-for-this-test',
  'sk-test-abcdefghijklmnopqrstuv',
  'abcdef0123456789abcdef0123456789ab',
  'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXowMTIzNDU2Nzg5',
])('redacts secret-shaped values from stored messages and raw events: %s', async (secret) => {
  const { root, child, chat, saved } = await turn();
  child.stdout?.emit(
    'data',
    Buffer.from(JSON.stringify({ type: 'turn.failed', error: { message: secret } })),
  );
  await settle(child, saved);
  const value = secret.split(/[= ]/).at(-1) as string;
  expect(JSON.stringify(saved().messages)).not.toContain(value);
  expect(
    saved()
      .messages.filter((message) => !message.end)
      .at(-1)?.detail,
  ).toMatch(/\[(?:redacted|key|token)\]/);
  expect(await readFile(join(root, '.ape/chats', chat.id, 'events.jsonl'), 'utf8')).not.toContain(
    value,
  );
});
