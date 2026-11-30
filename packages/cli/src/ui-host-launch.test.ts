import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { format } from 'node:util';
import type { Chat, Viewer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import * as agentProcess from './commands/ui/chat/agent-process.ts';
import { personForTurn } from './commands/ui/chat/person.ts';
import * as processFacts from './commands/ui/chat/process-facts.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { ChatEngineOptions } from './commands/ui/chat/turn-state.ts';
import type { UiIdentity } from './commands/ui/host.ts';
import { Runner, type Start } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { promptText } from './test/prompt-text.ts';

const sandbox = resolve('.ape/hl1-host-launch');
mkdirSync(sandbox, { recursive: true });
const engines: ChatEngine[] = [];
const servers: Server[] = [];
// Opaque and unlike a credential pattern: scans must not depend on credential redaction.
const subject = 'HL1 private "seat" \\ 17';
const viewer = (): Viewer => ({ name: 'Verified sender', role: 'owner', rights: 'all', own: true });
const person = (value: string | undefined = subject) => ({
  identity: { viewer: viewer(), ...(value !== undefined ? { subject: value } : {}) },
  hosted: true,
});

function child(): ChildProcess {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    signalCode: null,
  }) as unknown as ChildProcess;
}

async function fixture(options: ChatEngineOptions = {}) {
  const root = mkdtempSync(join(sandbox, 'product-'));
  const children: ChildProcess[] = [];
  const prompts: string[] = [];
  const start = vi.fn<Start>(() => {
    const running = child();
    const index = children.length;
    prompts[index] = '';
    running.stdin?.on('data', (chunk) => {
      prompts[index] += chunk;
    });
    children.push(running);
    return running;
  });
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
    ...options,
  });
  engines.push(engine);
  const chat = await engine.create({ work: 'loop', page: 'brief' });
  return { root, engine, chat, start, children, prompts };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function finish(run: Fixture, code = 0, output?: string) {
  const running = run.children.at(-1) as ChildProcess;
  running.stdout?.emit(
    'data',
    Buffer.from(
      output ??
        '{"type":"assistant","message":{"content":[{"type":"text","text":"Done"}]}}\n{"type":"result","is_error":false,"session_id":"session-1"}\n',
    ),
  );
  running.emit('close', code);
  await expect.poll(() => run.engine.get(run.chat.id)?.state).toBe(code ? 'failed' : 'idle');
}

async function serve(run: Fixture, identity: UiIdentity = person().identity) {
  const options = {
    product: 'Fixture',
    stack: new Stack(run.root, { app: '', admin: '', api: '' }),
    runner: new Runner(run.root, run.start),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    signIn: async () => identity,
    script: async () => '',
    routes: [
      ...chatRoutes(run.engine),
      ...studioRoutes(run.root, async () => ({
        product: { name: 'Fixture', branch: 'main' },
        agents: { file: null, found: [] },
        stack: options.stack.info(),
        runs: {},
        seeds: [],
      })),
    ],
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const origin = `http://127.0.0.1:${port}`;
  return async (path: string, body?: unknown) => {
    const response = await fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, text: await response.text() };
  };
}

function files(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const engine of engines.splice(0)) await engine.shutdown();
  vi.restoreAllMocks();
});
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it('passes the frozen verified sender to the host for a send, resume and permission answer', async () => {
  const run = await fixture();
  const identity = person().identity;
  const call = await serve(run, identity);
  expect(
    (
      await call(`/api/chats/${run.chat.id}/send`, {
        text: 'Start',
        subject: 'Forged subject',
        identity: { subject: 'Forged identity' },
      })
    ).status,
  ).toBe(202);
  const context = run.start.mock.calls[0]?.[2];
  expect(context).toMatchObject({
    chatId: run.chat.id,
    agent: 'claude',
    purpose: 'send',
    person: personForTurn(person()),
  });
  expect(Object.isFrozen(context?.person)).toBe(true);
  expect(Object.isFrozen(context?.person?.identity)).toBe(true);
  identity.subject = 'A later request';
  identity.viewer.name = 'Another person';
  expect(context?.person?.identity).toEqual(person().identity);
  await finish(run);
  await run.engine.send(run.chat.id, 'Continue', [], false, person());
  expect(run.start.mock.calls[1]?.[2]).toMatchObject({
    chatId: run.chat.id,
    agent: 'claude',
    purpose: 'resume',
    person: personForTurn(person()),
  });
  // A permission notice is already part of the conversation; its answer is an ordinary send.
  const outside = join(run.root, '..', 'reference', 'notes.md');
  await finish(
    run,
    0,
    `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'read', name: 'Read', input: { file_path: outside } }] } })}\n${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'read', is_error: true, content: 'Permission to use Read has been denied' }] } })}\n{"type":"result","is_error":false,"session_id":"session-1"}\n`,
  );
  expect(run.engine.get(run.chat.id)?.messages.some((m) => m.permission)).toBe(true);
  await run.engine.send(run.chat.id, 'Continue without that read', [], false, person());
  expect(run.start.mock.calls[2]?.[2]).toMatchObject({
    chatId: run.chat.id,
    agent: 'claude',
    purpose: 'permission',
    person: personForTurn(person()),
  });
  await finish(run);
  // The old notice cannot label later ordinary sends as permission answers.
  await run.engine.send(run.chat.id, 'Next step', [], false, person());
  expect(run.start.mock.calls[3]?.[2]?.purpose).toBe('resume');
  await finish(run);
});

it('freezes the subject before the first await and keeps it out of the process record', async () => {
  const run = await fixture();
  const running = child();
  Object.assign(running, { pid: 123456789 });
  run.children.push(running);
  run.start.mockReturnValue(running);
  vi.spyOn(processFacts, 'factsSupported').mockReturnValue(true);
  vi.spyOn(agentProcess, 'agentProcess').mockResolvedValue({
    pid: 123456789,
    started: 'host-child',
  });
  const sender = person();
  const sending = run.engine.send(run.chat.id, 'Start', [], false, sender);
  sender.identity.subject = 'Changed before startup';
  await sending;
  expect(run.start.mock.calls[0]?.[2]?.person?.identity.subject).toBe(subject);
  const recorded = join(run.root, '.ape/chats', run.chat.id, 'process.json');
  expect(JSON.parse(readFileSync(recorded, 'utf8'))).toMatchObject({
    pid: 123456789,
    started: 'host-child',
    owner: { pid: process.pid },
  });
  for (const file of files(run.root)) {
    expect(readFileSync(file, 'utf8'), file).not.toContain(JSON.stringify(subject).slice(1, -1));
  }
  await finish(run);
});

it('starts a fresh takeover as the same person and retries the saved session as a new sender', async () => {
  const run = await fixture({
    detect: async () => [
      { id: 'claude', state: 'ready' },
      { id: 'opencode', state: 'ready' },
    ],
  });
  await writeAgentsFile(run.root, {
    default: 'claude',
    work: { design: 'opencode' },
    level: 'guide',
  });
  run.chat = await run.engine.create({ work: 'design', page: 'prototype' });
  const sender = person();
  await run.engine.send(run.chat.id, 'Draw', [], false, sender);
  const first = run.start.mock.calls[0]?.[2];
  sender.identity.subject = 'Later subject';
  run.children[0]?.stdout?.emit(
    'data',
    Buffer.from(
      `${JSON.stringify({ type: 'error', error: { name: 'ProviderAuthError', message: 'Not logged in' } })}\n`,
    ),
  );
  run.children[0]?.emit('close', 1);
  await expect.poll(() => run.start.mock.calls.length).toBe(2);
  expect(first?.agent).toBe('opencode');
  expect(run.start.mock.calls[0]?.[0].env?.OPENCODE_CONFIG_CONTENT).toBeDefined();
  expect(run.start.mock.calls[1]?.[0]).not.toHaveProperty('env');
  expect(run.start.mock.calls[1]?.[2]).toEqual({
    chatId: run.chat.id,
    agent: 'claude',
    purpose: 'send',
    person: first?.person,
  });
  expect(run.start.mock.calls[1]?.[2]?.person).toBe(first?.person);
  run.children[1]?.stderr?.emit('data', Buffer.from('ordinary failure'));
  await finish(run, 1, 'ordinary failure');
  for (const file of files(run.root))
    expect(readFileSync(file, 'utf8'), file).not.toContain(JSON.stringify(subject).slice(1, -1));
  const retrySender = person('New verified sender');
  const saved = run.engine.store.get(run.chat.id) as Chat;
  saved.agent = 'claude';
  saved.session = 'retry-session';
  run.engine.store.save(saved);
  await writeAgentsFile(run.root, { default: 'claude', work: {}, level: 'guide' });
  await run.engine.send(run.chat.id, 'Draw', [], false, retrySender);
  expect(run.start.mock.calls[2]?.[2]).toMatchObject({
    purpose: 'resume',
    person: personForTurn(retrySender),
  });
  await finish(run);
});

it('labels a permission answer for its agent and a takeover as a fresh send by the same person', async () => {
  const run = await fixture({
    detect: async () => [
      { id: 'claude', state: 'ready' },
      { id: 'opencode', state: 'ready' },
    ],
  });
  await writeAgentsFile(run.root, {
    default: 'opencode',
    work: { design: 'claude' },
    level: 'guide',
  });
  run.chat = await run.engine.create({ work: 'design', page: 'prototype' });
  run.chat.session = 'permission-session';
  run.chat.messages.push({
    from: 'system',
    agent: 'claude',
    text: 'Needs a folder',
    at: new Date().toISOString(),
    permission: {
      path: '../reference',
      setting: 'permissions.additionalDirectories',
      file: '.claude/settings.local.json',
    },
  });
  run.engine.store.save(run.chat);
  await run.engine.send(run.chat.id, 'Go on without it', [], false, person());
  const answering = run.start.mock.calls[0]?.[2];
  expect(answering?.purpose).toBe('permission');
  run.children[0]?.stderr?.emit('data', Buffer.from('Not logged in'));
  run.children[0]?.emit('close', 1);
  await expect.poll(() => run.start.mock.calls.length).toBe(2);
  const takeover = run.start.mock.calls[1]?.[2];
  expect(takeover?.purpose).toBe('send');
  expect(takeover?.agent).toBe('opencode');
  expect(run.start.mock.calls[0]?.[0]).not.toHaveProperty('env');
  expect(run.start.mock.calls[1]?.[0].env?.OPENCODE_CONFIG_CONTENT).toBeDefined();
  expect(takeover?.person).toBe(answering?.person);
  await finish(run, 1, 'ordinary failure');
});

it.each([undefined, ''])(
  'preserves absent or empty subject %s without inventing one',
  async (value) => {
    const run = await fixture();
    const sender = {
      identity: { viewer: viewer(), ...(value !== undefined ? { subject: value } : {}) },
      hosted: true,
    };
    await run.engine.send(run.chat.id, 'Start', [], false, sender);
    expect(run.start.mock.calls[0]?.[2]?.person?.identity).toEqual(sender.identity);
    expect(Object.hasOwn(run.start.mock.calls[0]?.[2]?.person?.identity ?? {}, 'subject')).toBe(
      value !== undefined,
    );
    await finish(run);
    await run.engine.send(run.chat.id, 'No person');
    expect(run.start.mock.calls[1]?.[2]?.person).toBeUndefined();
    await finish(run);
  },
);

it('preserves numeric subjects in normal child output and finishes the turn successfully', async () => {
  const run = await fixture();
  await run.engine.send(run.chat.id, 'Start', [], false, person('42'));
  const output =
    '{"type":"assistant","message":{"content":[{"type":"text","text":"Changed 42 lines"}]}}\n{"type":"result","is_error":false,"session_id":"9f1c-42aa-7b"}\n';
  await finish(run, 0, output);
  const chat = run.engine.get(run.chat.id);
  expect(chat?.session).toBe('9f1c-42aa-7b');
  expect(chat?.messages.some((m) => m.text === 'Changed 42 lines')).toBe(true);
  expect(chat?.messages.at(-1)?.end?.failed).toBeUndefined();
  expect(readFileSync(join(run.root, '.ape/chats', run.chat.id, 'events.jsonl'), 'utf8')).toBe(
    output,
  );
});

it('keeps a permission answer labelled when a comment arrives during startup', async () => {
  const detect = vi.fn<NonNullable<ChatEngineOptions['detect']>>(async () => [
    { id: 'claude', state: 'ready' },
  ]);
  const run = await fixture({ detect });
  run.chat.session = 'permission-session';
  run.chat.messages.push({
    from: 'system',
    agent: 'claude',
    text: 'Needs a folder',
    at: new Date().toISOString(),
    permission: {
      path: '../reference',
      setting: 'permissions.additionalDirectories',
      file: '.claude/settings.local.json',
    },
  });
  run.engine.store.save(run.chat);
  const call = await serve(run);
  const detecting = Promise.withResolvers<Awaited<ReturnType<typeof detect>>>();
  detect.mockReturnValueOnce(detecting.promise);
  const sending = run.engine.send(run.chat.id, 'Go on without it', [], false, person());
  await expect.poll(() => detect.mock.calls.length).toBe(2);
  try {
    expect((await call(`/api/chats/${run.chat.id}/comments`, { text: 'A comment' })).status).toBe(
      202,
    );
  } finally {
    detecting.resolve([{ id: 'claude', state: 'ready' }]);
    await sending;
  }
  expect(run.start.mock.calls[0]?.[2]?.purpose).toBe('permission');
  await finish(run);
});

it('keeps existing two-argument launchers and their child IO working', async () => {
  const running = child();
  const start: Start = (_spec, _cwd) => running;
  const run = await fixture({ start });
  run.children.push(running);
  const input = vi.spyOn(running.stdin as PassThrough, 'end');
  await run.engine.send(run.chat.id, 'Start', [], false, person());
  expect(input).toHaveBeenCalledOnce();
  const sent = promptText(String(input.mock.calls[0]?.[0]));
  expect(sent).toContain('Start');
  expect(sent).not.toContain(subject);
  await finish(run);
  expect(run.engine.get(run.chat.id)?.messages.some((m) => m.text === 'Done')).toBe(true);
});

it('keeps ordinary commands on the existing two-argument start call', () => {
  const running = child();
  const start = vi.fn<Start>(() => running);
  const spec = { program: 'pnpm' as const, args: ['test'], json: false };
  const runner = new Runner(sandbox, start);
  expect(runner.run('test', spec)).toBe(true);
  expect(start.mock.calls).toEqual([[spec, sandbox]]);
  running.emit('close', 0);
});

it.each(['throw', 'error', 'stderr', 'stdout', 'record'] as const)(
  "keeps BuffCore's subject handling out of every file, response, prompt and log on %s",
  async (failure) => {
    const logs = ['log', 'error', 'warn', 'info', 'debug'].map((method) =>
      vi.spyOn(console, method as 'log').mockImplementation(() => {}),
    );
    const run = await fixture();
    const call = await serve(run);
    if (failure === 'throw')
      run.start.mockImplementation(() => {
        throw new Error(subject);
      });
    if (failure === 'record') {
      vi.spyOn(processFacts, 'factsSupported').mockReturnValue(true);
      vi.spyOn(agentProcess, 'agentProcess').mockRejectedValue(new Error(subject));
      const running = child();
      Object.assign(running, { pid: 123456789 });
      run.start.mockReturnValue(running);
      // Recording stops the child before returning; its close still drives normal completion.
      vi.spyOn(
        run.engine as unknown as { kill: (child: ChildProcess) => void },
        'kill',
      ).mockImplementation((running) => {
        running.emit('close', 1);
      });
    }
    const replies = [await call(`/api/chats/${run.chat.id}/send`, { text: 'Start' })];
    if (!['throw', 'record'].includes(failure)) {
      const running = run.children.at(-1) as ChildProcess;
      if (failure === 'error') running.emit('error', new Error('ordinary failure'));
      else if (failure === 'stderr') {
        running.stderr?.emit('data', Buffer.from('ordinary '));
        running.stderr?.emit('data', Buffer.from('failure'));
        running.emit('close', 1);
      } else {
        const text = `${JSON.stringify({ type: 'result', is_error: true, result: 'ordinary failure' })}\nordinary failure\n`;
        for (const byte of Buffer.from(text)) running.stdout?.emit('data', Buffer.from([byte]));
        running.emit('close', 1);
      }
    }
    await expect.poll(() => run.engine.get(run.chat.id)?.state).toBe('failed');
    for (const path of [
      '/api/state',
      '/api/studio',
      '/api/chats',
      `/api/chats/${run.chat.id}`,
      '/',
    ])
      replies.push(await call(path));
    replies.push(await call(`/api/chats/${run.chat.id}/send`, { text: 'Retry' }));
    const retry = run.children.at(-1);
    retry?.emit('close', 1);
    await expect.poll(() => run.engine.get(run.chat.id)?.state).toBe('failed');
    for (const value of [
      JSON.stringify(replies),
      JSON.stringify(run.engine.all()),
      ...run.prompts.map(promptText),
    ]) {
      expect(value).not.toContain(subject);
      expect(value).not.toContain(JSON.stringify(subject).slice(1, -1));
    }
    for (const reply of replies)
      expect(reply.text).not.toContain(JSON.stringify(subject).slice(1, -1));
    for (const file of files(run.root)) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toContain(subject);
      expect(text, file).not.toContain(JSON.stringify(subject).slice(1, -1));
    }
    const logged = logs.flatMap((log) => log.mock.calls.map((call) => format(...call))).join('\n');
    expect(logged).not.toContain(subject);
    expect(logged).not.toContain(JSON.stringify(subject).slice(1, -1));
  },
);
