import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { diagnosticDetail } from './commands/ui/chat/detail.ts';
import { failureSentence } from './commands/ui/chat/failure.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { composePrompt, failure } from './commands/ui/chat/prompt.ts';
import { ChatStore, message } from './commands/ui/chat/store.ts';
import { type TurnResult, watchTurn } from './commands/ui/chat/stream.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { whoResult } from './commands/who.ts';

const sandbox = resolve('.ape/m14b-id-sinks');
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

const hex = 'd15ea5ed1234567890abcdef12345678';
const id = `ape-${hex}`;
const escaped = (text: string) =>
  [...text].map((char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
const cases = [
  `x${id}y`,
  `xturn=${hex}y`,
  `xTURN=${hex.toUpperCase()}y`,
  `x${escaped(id)}y`,
  `x\\u0074urn=${hex}y`,
  JSON.stringify({ message: `x${id}y` }).replace('ape-', '\\u0061pe-'),
  JSON.stringify({ message: `xturn=${hex}y` }).replace('turn=', '\\u0074urn='),
];

async function publicBodies(root: string, text: string) {
  const stack = new Stack(root, { app: '', admin: '', api: '' }, undefined, async () => false);
  const options = {
    product: text,
    stack,
    runner: { all: () => ({}) } as Runner,
    plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
  };
  const state = await studioState(root, options, async () => [])();
  const who = await whoResult(undefined, root, async () => [
    { id: 'codex', state: 'ready', version: text },
  ]);
  const server = createUiServer({
    ...options,
    token: 'fixture',
    script: async () => text,
    routes: [
      { method: 'GET', path: '/api/census', handle: () => ({ status: 200, body: { text } }) },
    ],
  });
  try {
    const port = await listenLocal(server, 0);
    const base = `http://127.0.0.1:${port}`;
    const http = await (
      await fetch(`${base}/api/census`, { headers: { 'x-ape-token': 'fixture' } })
    ).json();
    // send() is shared by text/JSON responses; the CLI currently polls JSON, not SSE.
    const wireText = await (await fetch(`${base}/page.js`)).text();
    return { state, who, http, wireText };
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

it.each(cases)(
  'scrubs historical/escaped/embedded ids at prompt, logger and error sinks: %s',
  async (text) => {
    const root = await mkdtemp(join(sandbox, 'sink-'));
    const store = new ChatStore(root);
    const chat = store.create({ work: 'design', page: 'brand' }, 'codex');
    chat.messages.push({ from: 'you', text, at: new Date().toISOString() });
    const prompts = [composePrompt(chat, root)];
    chat.session = 'resumed';
    prompts.push(composePrompt(chat, root));
    chat.agent = 'claude';
    prompts.push(composePrompt(chat, root));
    store.raw(chat.id, text);
    store.saveRetry(chat);
    const disk = await readFile(join(root, '.ape/chats', chat.id, 'chat.json'), 'utf8');
    // Simulate an earlier process's unsanitized history instead of relying only on today's writer.
    await writeFile(join(root, '.ape/chats', chat.id, 'chat.json'), JSON.stringify(chat));
    const historical = store.get(chat.id);
    chat.messages = [];
    message(chat, 'agent', text, 'codex', text);

    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    const ended = vi.fn<(result: TurnResult) => void>();
    watchTurn(child, codexAdapter(), chat, store, () => false, ended);
    for (const event of [
      { type: 'item.completed', item: { type: 'agent_message', text } },
      { type: 'item.started', item: { type: 'command_execution', command: text } },
      { type: 'error', message: text },
    ])
      child.stdout?.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
    child.stderr?.emit('data', Buffer.from(text));
    child.emit('close', 1);
    expect(ended).toHaveBeenCalledOnce();
    const log = await readFile(join(root, '.ape/chats', chat.id, 'events.jsonl'), 'utf8');
    const sinks = {
      prompts,
      log,
      disk,
      historical,
      live: chat,
      error: failure(text),
      diagnostic: diagnosticDetail(text),
      sentence: failureSentence('codex', JSON.stringify({ message: text })),
      result: ended.mock.calls[0]?.[0],
      ...(await publicBodies(root, text)),
    };
    for (const [name, output] of Object.entries(sinks)) {
      const encoded = JSON.stringify(output);
      expect.soft(encoded, name).not.toMatch(new RegExp(hex, 'i'));
      expect.soft(encoded.replace(/\\+/g, '\\'), name).not.toContain(escaped(id));
      if (name !== 'sentence') expect.soft(encoded, name).toContain('launchid');
    }
  },
);
