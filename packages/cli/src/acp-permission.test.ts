import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  PermissionOption,
  RequestPermissionRequest,
  ToolCallUpdate,
} from '@agentclientprotocol/sdk';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { studioCall } from './commands/ui/chat/acp/calls.ts';
import {
  answerPermission,
  type Decision,
  type PermissionContext,
} from './commands/ui/chat/acp/permission.ts';
import { createToolMemory } from './commands/ui/chat/acp/tools.ts';
import {
  openPermissionChannel,
  type PermissionAnswer,
  type PermissionCall,
} from './commands/ui/chat/permission-channel.ts';

const root = mkdtempSync(join(tmpdir(), 'acp-permission-'));
const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const OPTIONS: PermissionOption[] = [
  { optionId: 'always', name: 'Always', kind: 'allow_always' },
  { optionId: 'once', name: 'Once', kind: 'allow_once' },
  { optionId: 'never', name: 'Never', kind: 'reject_always' },
  { optionId: 'no', name: 'No', kind: 'reject_once' },
];

/** A real channel that answers as told, and the calls it saw. */
function channel(answer: (call: PermissionCall) => Promise<PermissionAnswer>) {
  const calls: PermissionCall[] = [];
  const opened = openPermissionChannel((call) => {
    calls.push(call);
    return answer(call);
  });
  closers.push(opened.close);
  return { path: opened.path, calls };
}

const decisions: Decision[] = [];
function ask(
  toolCall: ToolCallUpdate,
  path: string,
  extra: Partial<PermissionContext> = {},
  options = OPTIONS,
) {
  const request: RequestPermissionRequest = { sessionId: 's', toolCall, options };
  return answerPermission(request, {
    cwd: root,
    root,
    hidden: ['.env', 'secrets/'],
    channel: path,
    signal: new AbortController().signal,
    memory: createToolMemory(),
    quirk: {},
    decided: (decision) => decisions.push(decision),
    reason: () => undefined,
    ...extra,
  });
}

const notes = join(root, 'notes.txt');
const edit: ToolCallUpdate = {
  toolCallId: 'p1',
  title: 'Edit notes.txt',
  kind: 'edit',
  locations: [{ path: notes }],
};
const picked = (optionId: string) => ({ outcome: { outcome: 'selected', optionId } });
const cancelled = { outcome: { outcome: 'cancelled' } };

describe('ACP permission requests', () => {
  it('asks the studio and picks allow once on an allow, never always', async () => {
    const studio = channel(async () => ({ allow: true }));
    expect(await ask(edit, studio.path)).toEqual(picked('once'));
    expect(studio.calls).toEqual([{ tool: 'Edit', input: { file_path: notes, paths: [notes] } }]);
    expect(decisions.at(-1)).toEqual({ id: 'p1', outcome: 'allowed', by: 'studio', tool: 'Edit' });
  });

  it('picks reject once on a deny, and keeps the reason', async () => {
    const studio = channel(async () => ({ allow: false, message: 'not now' }));
    const reasons: string[] = [];
    expect(await ask(edit, studio.path, { reason: (m) => reasons.push(m) })).toEqual(picked('no'));
    expect(reasons).toEqual(['not now']);
  });

  it('refuses a hidden path in every spelling without asking', async () => {
    const studio = channel(async () => ({ allow: true }));
    const spellings = [
      '.env',
      'app/.env',
      join(root, '.env'),
      'app\\.env',
      pathToFileURL(join(root, '.env')).href,
      pathToFileURL(join(tmpdir(), 'other.txt')).href,
      '../other/x.txt',
      resolve(root, '..', 'x'),
      tmpdir(),
    ];
    // Windows reads these as `.env` or `secrets/`: case, streams, trailing dots and spaces.
    const windows = [
      '.ENV',
      `${root}\\.Env`,
      'Secrets/k',
      '.env::$DATA',
      '.env:stream',
      '.env.',
      '.env ',
      '.env. .',
    ];
    const cases = [
      ...spellings.map((path) => ({ path, extra: {} })),
      ...windows.map((path) => ({ path, extra: { platform: 'win32' as const } })),
    ];
    for (const { path, extra } of cases) {
      expect(
        await ask({ toolCallId: 'h', kind: 'read', rawInput: { path } }, studio.path, extra),
      ).toEqual(picked('no'));
      expect(
        await ask({ toolCallId: 'h', kind: 'read', locations: [{ path }] }, studio.path, extra),
      ).toEqual(picked('no'));
    }
    for (const rawInput of [{ paths: ['ok.txt', 'secrets/k'] }, { new_path: '.env' }])
      expect(await ask({ toolCallId: 'h', kind: 'move', rawInput }, studio.path)).toEqual(
        picked('no'),
      );
    expect(studio.calls).toEqual([]);
    expect(decisions.at(-1)).toEqual({ id: 'h', outcome: 'refused', by: 'rule' });
  });

  it('asks about another case on Linux, where `.ENV` is not `.env`, by design', async () => {
    const studio = channel(async () => ({ allow: true }));
    for (const path of ['.ENV', 'Secrets/k'])
      expect(
        await ask({ toolCallId: 'l', kind: 'read', rawInput: { path } }, studio.path, {
          platform: 'linux',
        }),
      ).toEqual(picked('once'));
    expect(studio.calls).toHaveLength(2);
  });

  it('merges what earlier updates announced into a request that names its call by id', async () => {
    const studio = channel(async () => ({ allow: true }));
    const memory = createToolMemory();
    memory.note({ toolCallId: 't1', kind: 'read', locations: [{ path: join(root, '.env') }] });
    expect(await ask({ toolCallId: 't1' }, studio.path, { memory })).toEqual(picked('no'));
    memory.note({ toolCallId: 't2', kind: 'edit', rawInput: { path: '.env' } });
    expect(
      await ask({ toolCallId: 't2', rawInput: { path: 'ok.txt' } }, studio.path, { memory }),
    ).toEqual(picked('no'));
    expect(studio.calls).toEqual([]);
  });

  it('refuses when the studio never answers or the channel is closed', async () => {
    const studio = channel(() => new Promise<PermissionAnswer>(() => undefined));
    expect(await ask(edit, studio.path, { timeout: 200 })).toEqual(picked('no'));
    const server = createServer((socket) => socket.destroy());
    const path =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\acp-closed-${process.pid}`
        : join(root, 'closed.sock');
    await new Promise<void>((done) => server.listen(path, done));
    expect(await ask(edit, path)).toEqual(picked('no'));
    await new Promise<void>((done) => server.close(() => done()));
    expect(await ask(edit, path)).toEqual(picked('no'));
  });

  it('answers cancelled when the turn stops while waiting, or has already ended', async () => {
    const studio = channel(() => new Promise<PermissionAnswer>(() => undefined));
    const stop = new AbortController();
    const answer = ask(edit, studio.path, { signal: stop.signal });
    setTimeout(() => stop.abort(), 100);
    expect(await answer).toEqual(cancelled);
    const quiet = channel(async () => ({ allow: true }));
    expect(await ask(edit, quiet.path, { signal: AbortSignal.abort() })).toEqual(cancelled);
    expect(quiet.calls).toEqual([]);
  });

  it('picks by kind only: never always, cancelled for a missing kind or a shared id', async () => {
    const studio = channel(async () => ({ allow: true }));
    const always: PermissionOption[] = [
      { optionId: 'always', name: 'Always', kind: 'allow_always' },
      { optionId: 'never', name: 'Never', kind: 'reject_always' },
    ];
    expect(await ask(edit, studio.path, {}, always)).toEqual(cancelled);
    expect(studio.calls).toEqual([]);
    const shared: PermissionOption[] = [
      { optionId: 'x', name: 'Yes', kind: 'allow_once' },
      { optionId: 'x', name: 'No', kind: 'reject_once' },
    ];
    expect(await ask(edit, studio.path, {}, shared)).toEqual(cancelled);
    const sharedAlways: PermissionOption[] = [
      { optionId: 'x', name: 'Always', kind: 'allow_always' },
      { optionId: 'x', name: 'Once', kind: 'allow_once' },
    ];
    expect(await ask(edit, studio.path, {}, sharedAlways)).toEqual(cancelled);
    const deny = channel(async () => ({ allow: false }));
    expect(await ask(edit, deny.path, {}, shared)).toEqual(cancelled);
  });
});

describe("the studio's call", () => {
  const call = (fields: ToolCallUpdate, platform: NodeJS.Platform = 'linux', questions = false) =>
    studioCall(
      createToolMemory().note(fields),
      root,
      { questionsAsPermissions: questions },
      platform,
    );

  it('is shaped from the kind and input, never the title', () => {
    expect(
      call({ toolCallId: 'a', kind: 'execute', title: 'ls', rawInput: { command: 'ls -la' } }),
    ).toEqual({
      tool: 'Bash',
      input: { command: 'ls -la' },
    });
    expect(
      call({ toolCallId: 'a', kind: 'execute', rawInput: { command: ['echo', "it's"] } }, 'win32'),
    ).toEqual({ tool: 'PowerShell', input: { command: "echo 'it''s'" } });
    expect(
      call({
        toolCallId: 'a',
        kind: 'execute',
        rawInput: { command: 'git', args: ['log', 'a b'] },
      }),
    ).toEqual({
      tool: 'Bash',
      input: { command: "git log 'a b'" },
    });
    const a = join(root, 'a');
    const b = join(root, 'b');
    expect(
      call({ toolCallId: 'a', kind: 'move', rawInput: { source: 'a', destination: 'b' } }),
    ).toEqual({
      tool: 'Edit',
      input: { file_path: a, paths: [a, b] },
    });
    expect(call({ toolCallId: 'a', kind: 'search', title: 'x' })).toEqual({
      tool: 'Read',
      input: { file_path: root, paths: [root] },
    });
    expect(
      call({ toolCallId: 'a', kind: 'fetch', rawInput: { url: 'https://example.com' } }),
    ).toEqual({
      tool: 'WebFetch',
      input: { url: 'https://example.com' },
    });
    expect(call({ toolCallId: 'a', kind: 'switch_mode', rawInput: { mode: 'yolo' } })).toEqual({
      tool: 'mode',
      input: { mode: 'yolo' },
    });
    expect(
      call({ toolCallId: 'a', kind: 'think', title: 'Edit .env', rawInput: { path: 'x' } }),
    ).toEqual({
      tool: 'unknown',
      input: { kind: 'think' },
    });
    expect(call({ toolCallId: 'a', kind: 'edit', title: 'Edit notes.txt' })).toEqual({
      tool: 'unknown',
      input: { kind: 'edit' },
    });
  });

  it('names a question, with a short excerpt', () => {
    const long = 'Which one? '.repeat(40);
    const question = call({
      toolCallId: 'q',
      content: [{ type: 'content', content: { type: 'text', text: long } }],
    });
    expect(question.tool).toBe('question');
    expect(question.input).toEqual({});
    expect(question.excerpt?.length).toBeLessThanOrEqual(200);
    expect(
      call({ toolCallId: 'q', kind: 'other', rawInput: { path: 'a' } }, 'linux', true).tool,
    ).toBe('question');
    expect(call({ toolCallId: 'q', kind: 'other', rawInput: { path: 'a' } }).tool).toBe('unknown');
  });
});
