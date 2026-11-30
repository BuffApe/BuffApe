import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { stdinInput } from './commands/ui/chat/attachments.ts';
import * as orphans from './commands/ui/chat/orphans.ts';
import { buildArgs, t } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { turnFact } from './commands/ui/chat/turn-fact.ts';
import { noteFailure } from './commands/ui/chat/unsent.ts';
import { initFixtureGit } from './test/fixture-git.ts';
import { promptText } from './test/prompt-text.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const sandbox = resolve('.ape/resume-message');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 20_000 });
const chunk = (event: unknown) => Buffer.from(`${JSON.stringify(event)}\n`);

// Claude's plain stdin gives up after 3 s; the shim keeps the rule at about 1/30 of the size.
const WINDOW_MS = 100;
const SLOW_MS = 400;
const PLAIN_LINES = [
  'Warning: no stdin data received in 3s, proceeding without it.',
  'Error: Input must be provided either through stdin or as a prompt argument when using --print',
];

const fakeChild = () =>
  Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    kill: vi.fn(),
  }) as unknown as ChildProcess;

/** A Claude that waits quietly for stream-json input and gives up on plain stdin after its window. */
function claudeShim(args: readonly string[], seen: { args: string[][]; said: string[] }) {
  seen.args.push([...args]);
  const stream = args.join(' ').includes('--input-format stream-json');
  const child = fakeChild();
  let input = '';
  child.stdin?.on('data', (data) => {
    input += data;
  });
  child.stdin?.on('finish', () => {
    if (!input) return;
    seen.said.push(promptText(input));
    const reply = { type: 'assistant', message: { content: [{ type: 'text', text: 'Read it.' }] } };
    child.stdout?.emit('data', chunk(reply));
    child.stdout?.emit('data', chunk({ type: 'result', is_error: false, session_id: 'session-2' }));
    child.emit('close', 0);
  });
  if (!stream)
    setTimeout(() => {
      if (input) return;
      child.stderr?.emit('data', Buffer.from(`${PLAIN_LINES.join('\n')}\n`));
      child.emit('close', 1);
    }, WINDOW_MS);
  return child;
}

async function studio(start: (args: readonly string[]) => ChildProcess) {
  const root = await mkdtemp(join(sandbox, 'product-'));
  await writeAgentsFile(root, { default: 'claude', work: {}, level: 'guide' });
  const engine = new ChatEngine(root, {
    start: (spec) => start(spec.args),
    stop: vi.fn(),
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  const chat = await engine.create({ work: 'loop', page: 'plan' });
  const saved = () => engine.store.get(chat.id) as Chat;
  return { engine, chat, saved };
}

it.each([
  ['start', undefined],
  ['resume', 'session-1'],
])('every Claude %s turn reads stream-json, with the words unchanged', (_, session) => {
  expect(buildArgs('claude', { session, work: 'loop' }).slice(-2)).toEqual([
    '--input-format',
    'stream-json',
  ]);
  const png = { path: 'unused.png', type: 'image/png' as const };
  expect(buildArgs('claude', { session, work: 'loop', images: [png] }).join(' ')).toContain(
    '--input-format stream-json',
  );
  const prompt = 'Line "one"\n  two \\ ünïcode ✓\n';
  const line = stdinInput('claude', prompt, []);
  expect(line.endsWith('\n')).toBe(true);
  expect(JSON.parse(line)).toEqual({
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text: prompt }] },
  });
  expect(stdinInput('codex', prompt, [])).toBe(prompt);
  expect(stdinInput('opencode', prompt, [])).toBe(prompt);
});

it.each([
  ['start', undefined],
  ['resume after a held command', 'session-1'],
])(
  'delivers the message of a %s turn although the text comes after the CLI window',
  async (_, session) => {
    const seen = { args: [] as string[][], said: [] as string[] };
    // The proven process identity is slow (a loaded machine): the text is written only after it.
    vi.spyOn(orphans, 'recordTurn').mockImplementation(
      () => new Promise((done) => setTimeout(() => done(true), SLOW_MS)),
    );
    const f = await studio((args) => claudeShim(args, seen));
    if (session) {
      const chat = f.engine.get(f.chat.id) as Chat;
      chat.session = session;
      f.engine.store.saveRetry(chat);
    }
    await f.engine.send(f.chat.id, 'Please continue with the brief.');
    await waitFor(() => expect(seen.said).toHaveLength(1));
    expect(seen.said[0]).toContain('Please continue with the brief.');
    if (session) expect(seen.args[0]).toContain('--resume');
    await waitFor(() => expect(f.saved().state).toBe('idle'));
    expect(f.saved().messages.some((m) => m.unsent || m.text === t('chat.unsent'))).toBe(false);
    expect(f.saved().messages.some((m) => m.text === 'Read it.')).toBe(true);
  },
);

/** A CLI that ends by itself: what it printed first, its stderr and its exit code. */
function endingCli(events: unknown[], stderr: string) {
  return () => {
    const child = fakeChild();
    child.stdin?.on('finish', () => {
      for (const event of events) child.stdout?.emit('data', chunk(event));
      if (stderr) child.stderr?.emit('data', Buffer.from(stderr));
      child.emit('close', 1);
    });
    return child;
  };
}

it('says plainly that a message the agent never read was not sent, once, and keeps the reason', async () => {
  const f = await studio(endingCli([], PLAIN_LINES.join('\n')));
  await f.engine.send(f.chat.id, 'Make the brief.');
  await waitFor(() => expect(f.saved().state).toBe('failed'));
  const unsent = f.saved().messages.filter((m) => m.text === t('chat.unsent'));
  expect(unsent).toHaveLength(1);
  expect(f.saved().messages.filter((m) => m.unsent)).toEqual(unsent);
  const fact = turnFact(f.saved());
  expect(fact).toMatchObject({ how: 'failed', startedAgent: false });
  // The reason stays the failure sentence, whose details hold what the CLI said.
  expect(fact?.reason).not.toBe(t('chat.unsent'));
  expect(f.saved().messages.some((m) => m.detail?.includes('Input must be provided'))).toBe(true);
});

it.each([
  ['output', [{ type: 'assistant', message: { content: [{ type: 'text', text: 'Started.' }] } }]],
  ['an error of its own', [{ type: 'error', error: { message: 'Rate limited.' } }]],
])('keeps the plain failure sentence of a turn that ended with %s', async (_, events) => {
  const f = await studio(endingCli(events, ''));
  await f.engine.send(f.chat.id, 'Make the brief.');
  await waitFor(() => expect(f.saved().state).toBe('failed'));
  expect(f.saved().messages.some((m) => m.unsent || m.text === t('chat.unsent'))).toBe(false);
});

it.each(['codex', 'opencode'] as const)(
  'does not say a %s message was not sent: those CLIs print their own failures after reading',
  (agent) => {
    const chat = { id: 'c', agent, messages: [{ from: 'you', text: 'Make the brief.' }] };
    const run = { chat, firstMessage: 0 };
    const result = { code: 1, done: false, failed: false, signedOut: false, error: 'network down' };
    noteFailure(run as never, result as never);
    expect(chat.messages.some((m: { text: string }) => m.text === t('chat.unsent'))).toBe(false);
    expect(chat.messages).toHaveLength(2);
  },
);
