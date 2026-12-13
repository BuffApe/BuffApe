import './test/without-studio-lock.ts';
import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, Server } from 'node:http';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import {
  type AgentsFile,
  type Chat,
  chatSchema,
  type FoundAgent,
} from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentName } from './commands/agent-names.ts';
import { writeAgentsFile } from './commands/agents-file.ts';
import { readSendBody } from './commands/ui/chat/attachments.ts';
import { CODEX_TURN_SHELL } from './commands/ui/chat/codex-overrides.ts';
import { codexFilesystem } from './commands/ui/chat/codex-permissions.ts';
import { AGENT_DEFS } from './commands/ui/chat/defs.ts';
import { type Install, WorktreeInstallError } from './commands/ui/chat/install.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { opencodeAdapter } from './commands/ui/chat/parse-opencode.ts';
import { agentStart, resolveAgent, turnEnvironment } from './commands/ui/chat/process.ts';
import {
  buildArgs,
  chatError,
  chatErrorMessage,
  composePrompt,
  safeSession,
  t,
} from './commands/ui/chat/prompt.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { installShutdown } from './commands/ui/chat/shutdown.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { withTurn } from './commands/ui/chat/turn-fact.ts';
import { ensureWorktree, workingTree } from './commands/ui/chat/worktree.ts';
import type { Runner } from './commands/ui/runner.ts';
import { type Start, stopTree } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import type { Stack } from './commands/ui/stack.ts';
import { initFixtureGit } from './test/fixture-git.ts';
import { withoutGuard } from './test/guard-args.ts';
import { promptText } from './test/prompt-text.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  // Git still runs: the studio's verified reads of main (authority-read.ts) spawn it.
  const git = ((file: string, ...rest: never[]) =>
    /(?:^|[\\/])git(?:\.exe)?$/i.test(file)
      ? actual.spawnSync(file, ...rest)
      : undefined) as typeof actual.spawnSync;
  return { ...actual, spawn: vi.fn(), spawnSync: vi.fn(git) };
});
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof fs>();
  return {
    ...actual,
    readFileSync: vi.fn(actual.readFileSync),
    lstatSync: vi.fn(actual.lstatSync),
    mkdirSync: vi.fn(actual.mkdirSync),
  };
});
vi.mock('./commands/ui/runner.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/runner.ts')>()),
  stopTree: vi.fn(),
}));

const sandbox = resolve('.ape', 'br31b-tests');
const token = 'workbench-test-token-keep-out-of-children';
const ready: FoundAgent[] = ['claude', 'codex', 'opencode'].map((id) => ({
  id: id as FoundAgent['id'],
  state: 'ready',
}));
const defaults: AgentsFile = { default: 'claude', work: {}, level: 'guide' };
const fixtures = new URL('./fixtures/chat/', import.meta.url);
const fixture = (id: string) => readFile(new URL(`${id}.jsonl`, fixtures), 'utf8');
async function approveCoding(root: string, change: string) {
  const commit = 'a'.repeat(40);
  const at = '2026-11-03T12:00:00.000Z';
  const directory = join(root, 'prototype/versions');
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, `${change}.json`),
    JSON.stringify({
      change,
      versions: [
        {
          version: 1,
          commit,
          at,
          why: 'Fixture',
          report: 'report',
          data: 'data',
          design: 'design',
        },
      ],
      approved: {
        version: 1,
        approval: {
          kind: 'prototype',
          signatures: [
            { by: 'fixture@example.test', at, commit, fingerprint: 'report:data:design' },
          ],
        },
      },
    }),
  );
}
const headless = {
  claude: buildArgs('claude', {}),
  codex: [] as string[],
  opencode: ['run', '--format', 'json'],
};
const resumeArgs = (agent: keyof typeof headless, session: string, folder?: string) => {
  if (agent !== 'opencode')
    return buildArgs(agent, { session, folder, work: agent === 'claude' ? 'loop' : 'design' });
  return [...headless.opencode, '--session', session];
};

function fakeChild(): ChildProcess {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    pid: 123456789,
    exitCode: null,
    kill: vi.fn(),
  }) as unknown as ChildProcess;
}

function replay(child: ChildProcess, text: string, code = 0): void {
  // Arbitrary chunk boundaries, including inside a multibyte character; final line has no LF.
  const bytes = Buffer.from(text.trimEnd());
  for (let i = 0; i < bytes.length; i += 7) child.stdout?.emit('data', bytes.subarray(i, i + 7));
  child.emit('close', code);
}

beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.mocked(spawn).mockReset();
  vi.mocked(spawnSync).mockReset();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

describe('chat routes and turns', () => {
  let root: string;
  let engine: ChatEngine;
  let server: Server;
  let origin: string;
  let children: ChildProcess[];
  let launches: { spec: Parameters<Start>[0]; cwd: string; raw: string; prompt: string }[];
  let start: Start;

  beforeEach(async () => {
    root = await mkdtemp(join(sandbox, 'product-'));
    headless.codex = buildArgs('codex', { folder: root, work: 'design' });
    children = [];
    launches = [];
    start = vi.fn((spec, cwd) => {
      const child = fakeChild();
      const launch = {
        spec,
        cwd,
        raw: '',
        get prompt() {
          return promptText(this.raw);
        },
      };
      child.stdin?.on('data', (chunk) => {
        launch.raw += chunk;
      });
      launches.push(launch);
      children.push(child);
      return child;
    });
    engine = new ChatEngine(root, {
      start,
      detect: async () => ready,
      worktree: async (base, change) => {
        const path = join(base, '.ape', 'worktrees', change);
        await mkdir(path, { recursive: true });
        return path;
      },
    });
    server = createUiServer({
      token,
      product: 'test',
      script: async () => '',
      routes: chatRoutes(engine),
      stack: { info: () => ({ state: 'stopped' }) } as unknown as Stack,
      runner: { all: () => ({}) } as unknown as Runner,
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    });
    let port = 7800;
    for (; port < 7900; port++) {
      try {
        await listenLocal(server, port);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
      }
    }
    origin = `http://127.0.0.1:${port}`;
  });
  afterEach(async () => {
    engine.stopAll();
    for (const child of children) child.emit('close', 1);
    await new Promise<void>((done) => server.close(() => done()));
  });

  async function call(
    path: string,
    body?: unknown,
    options: { token?: string; origin?: string } = {},
  ) {
    return fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'x-ape-token': options.token ?? token,
        Origin: options.origin ?? origin,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function create(work: Chat['work'] = 'loop', change?: string): Promise<Chat> {
    if (['coding', 'tests', 'fixes'].includes(work) && change) await approveCoding(root, change);
    const response = await call('/api/chats', {
      work,
      page: 'plan',
      ...(change ? { change } : {}),
    });
    expect(response.status).toBe(201);
    return chatSchema.parse(await response.json());
  }
  const send = (chat: Chat, text = 'Please update the example.') =>
    call(`/api/chats/${chat.id}/send`, { text });
  const get = async (chat: Chat) =>
    chatSchema.parse(await (await call(`/api/chats/${chat.id}`)).json());

  const image = { kind: 'image', type: 'image/png', data: 'aGVsbG8=' } as const;

  it.each(['claude', 'codex', 'opencode'] as const)(
    'stores a generated image path and supplies it to %s, including resume',
    async (agent) => {
      await writeAgentsFile(root, { ...defaults, default: agent });
      const chat = await create('coding', 'C-007');
      for (let turn = 0; turn < 2; turn++) {
        expect(
          (
            await call(`/api/chats/${chat.id}/send`, {
              text: 'Look',
              attachments: [{ ...image, name: '../../untrusted.png' }],
            })
          ).status,
        ).toBe(202);
        const folder = join(root, '.ape', 'chats', chat.id, 'files');
        const files = fs.readdirSync(folder);
        expect(files).toHaveLength(turn + 1);
        for (const file of files) {
          expect(file).toMatch(/^[a-f0-9-]{36}\.png$/);
          expect(await readFile(join(folder, file))).toEqual(Buffer.from('hello'));
        }
        const launch = launches[turn];
        expect(JSON.stringify(launch)).not.toContain('untrusted');
        if (agent === 'claude') {
          expect(launch?.spec.args.slice(-2)).toEqual(['--input-format', 'stream-json']);
          expect(JSON.parse(launch?.raw ?? '').message.content).toEqual([
            { type: 'text', text: expect.stringContaining('Look') },
            { type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } },
          ]);
        } else {
          const flag = agent === 'codex' ? '--image' : '--file';
          const args = launch?.spec.args ?? [];
          expect(args).toContain(flag);
          expect(
            files.map((file) =>
              agent === 'codex'
                ? relative(launch?.cwd as string, join(folder, file))
                : join(folder, file),
            ),
          ).toContain(args[args.indexOf(flag) + 1]);
          expect(launch?.prompt).toContain('Look');
          expect(args).not.toContain(image.data);
        }
        replay(children[turn] as ChildProcess, await fixture(agent));
        await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('idle'), {
          timeout: 90_000,
        });
      }
    },
  );

  it('quotes transcripts as the person’s words and keeps them for a later turn', async () => {
    const chat = await create();
    const text = 'First line\n> quoted speech\n"third line"';
    expect(
      (
        await call(`/api/chats/${chat.id}/send`, {
          text: 'My idea',
          attachments: [{ kind: 'transcript', text }],
        })
      ).status,
    ).toBe(202);
    const quoted = `${t('chat.transcript')}\n> First line\n> > quoted speech\n> "third line"`;
    expect((await get(chat)).messages[0]?.text).toBe(`My idea\n\n${quoted}`);
    expect(launches[0]?.prompt).toContain(JSON.stringify(`My idea\n\n${quoted}`));
    expect(fs.existsSync(join(root, '.ape', 'chats', chat.id, 'files'))).toBe(false);
    replay(children[0] as ChildProcess, await fixture('claude'));
    const saved = engine.store.get(chat.id) as Chat;
    delete saved.session;
    engine.store.save(saved);
    await send(chat, 'Continue');
    expect(launches[1]?.prompt).toContain('First line');
  });

  it('takes a reply such as "Approved both" as a message only: the unapproved version stays unapproved', async () => {
    const chat = await create();
    const file = join(root, 'prototype/versions/C-007.json');
    await mkdir(join(root, 'prototype/versions'), { recursive: true });
    const commit = 'a'.repeat(40);
    await writeFile(
      file,
      JSON.stringify({
        change: 'C-007',
        versions: [
          {
            version: 1,
            commit,
            at: '2026-11-03T12:00:00.000Z',
            why: 'Fixture',
            report: 'report',
            data: 'data',
            design: 'design',
          },
        ],
      }),
    );
    const before = await readFile(file);
    expect((await send(chat, 'Approved both')).status).toBe(202);
    expect(launches[0]?.prompt).toContain('Approved both');
    expect(Buffer.compare(await readFile(file), before)).toBe(0);
  });

  it.each([
    ['bad type', [{ ...image, type: 'image/gif' }]],
    ['too many', Array(9).fill(image)],
    ['too large', [{ ...image, data: 'A'.repeat(5 * 1024 * 1024 + 4) }]],
    ['bad data', [{ ...image, data: 'not base64!' }]],
    ['empty transcript', [{ kind: 'transcript', text: '' }]],
    ['long transcript', [{ kind: 'transcript', text: 'x'.repeat(20_001) }]],
  ])('refuses %s before writing any turn or file', async (_name, attachments) => {
    const chat = await create();
    const folder = join(root, '.ape', 'chats', chat.id);
    const before = await readFile(join(folder, 'chat.json'), 'utf8');
    expect((await call(`/api/chats/${chat.id}/send`, { text: 'Look', attachments })).status).toBe(
      400,
    );
    expect(await readFile(join(folder, 'chat.json'), 'utf8')).toBe(before);
    expect(fs.readdirSync(folder).sort()).toEqual(['chat.json', 'events.jsonl']);
    expect(start).not.toHaveBeenCalled();
  });

  it('accepts full-size text and eight escaped transcripts but refuses one byte past their cap', async () => {
    const chat = await create();
    const attachments = Array(8).fill({ kind: 'transcript', text: '\u0000'.repeat(20_000) });
    expect(
      (
        await call(`/api/chats/${chat.id}/send`, {
          text: '\u0000'.repeat(20_000),
          attachments,
        })
      ).status,
    ).toBe(202);
    const before = await get(chat);
    const raw = JSON.stringify({ text: 'Look' }).padEnd(1_100_001);
    const response = await fetch(`${origin}/api/chats/${chat.id}/send`, {
      method: 'POST',
      headers: { 'x-ape-token': token, Origin: origin },
      body: raw,
    });
    expect(response.status).toBe(400);
    expect(await get(chat)).toEqual(before);
    expect(start).toHaveBeenCalledOnce();
  });

  it('allows images to add room beyond the transcript send cap', async () => {
    const chat = await create();
    expect(
      (
        await call(`/api/chats/${chat.id}/send`, {
          text: 'Look',
          attachments: [{ ...image, data: 'A'.repeat(1_200_000) }],
        })
      ).status,
    ).toBe(202);
    expect(start).toHaveBeenCalledOnce();
  });

  it('keeps unsupported images honest in the system messages and prompt', async () => {
    const def = AGENT_DEFS.find((def) => def.id === 'claude');
    const turn = def?.turn;
    if (!turn) throw new Error('fixture missing');
    const support = turn.images;
    delete turn.images;
    try {
      const chat = await create();
      expect(
        (
          await call(`/api/chats/${chat.id}/send`, {
            text: 'Look',
            attachments: [image],
          })
        ).status,
      ).toBe(202);
      const warning = t('chat.imagesUnavailable', { agent: 'Claude Code' });
      expect((await get(chat)).messages).toContainEqual(
        expect.objectContaining({ from: 'system', text: warning }),
      );
      expect(launches[0]?.prompt).toContain(warning);
      expect(withoutGuard(launches[0]?.spec.args ?? [])).toEqual([
        'exec',
        'claude',
        ...headless.claude,
      ]);
    } finally {
      turn.images = support;
    }
  });

  it('refuses a symlinked files folder without overwriting its target', async () => {
    const chat = await create();
    const other = await mkdtemp(join(sandbox, 'image-outside-'));
    const folder = join(root, '.ape', 'chats', chat.id, 'files');
    fs.symlinkSync(other, folder, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      expect(
        (
          await call(`/api/chats/${chat.id}/send`, {
            text: 'Look',
            attachments: [image],
          })
        ).status,
      ).toBe(202);
      expect((await get(chat)).state).toBe('failed');
      expect(fs.readdirSync(other)).toEqual([]);
      expect(start).not.toHaveBeenCalled();
    } finally {
      fs.unlinkSync(folder);
    }
  });

  it.each(['claude', 'codex', 'opencode'] as const)(
    'replays %s into messages, stores raw lines and resumes its own session',
    async (agent) => {
      await writeAgentsFile(root, { ...defaults, default: agent });
      const chat = await create(agent === 'claude' ? 'loop' : 'design');
      const data = await fixture(agent);
      expect((await send(chat)).status).toBe(202);
      expect((await get(chat)).state).toBe('running');
      expect(withoutGuard(launches[0]?.spec.args ?? [])).toEqual([
        'exec',
        agent,
        ...headless[agent],
      ]);
      replay(children[0] as ChildProcess, data);
      const saved = await get(chat);
      expect(saved.state).toBe('idle');
      expect(saved.messages).toContainEqual(
        expect.objectContaining({ from: 'agent', text: 'Updated the example.', agent }),
      );
      expect(saved.messages.filter((m) => m.text === 'Updated the example.')).toHaveLength(1);
      expect(saved.messages.some((m) => m.text.includes('src/example.ts'))).toBe(true);
      expect(saved.messages.every((m) => !Number.isNaN(Date.parse(m.at)))).toBe(true);
      expect(saved.session).toBeTruthy();
      expect(await readFile(join(root, '.ape', 'chats', chat.id, 'events.jsonl'), 'utf8')).toBe(
        data,
      );
      expect((await send(chat, 'Continue.')).status).toBe(202);
      expect(withoutGuard(launches[1]?.spec.args ?? [])).toEqual([
        'exec',
        agent,
        ...resumeArgs(agent, saved.session as string, root),
      ]);
      expect(launches[1]?.prompt).toContain('Continue.');
      expect(launches[1]?.prompt).not.toContain('Please update');
      const list = await (await call('/api/chats')).json();
      expect(list).toEqual([
        {
          id: chat.id,
          title: 'plan',
          page: 'plan',
          state: 'running',
          agent,
          turn: expect.objectContaining({ state: 'running' }),
        },
      ]);
    },
  );

  it('keeps both the prompt and run token out of arguments and sends the prompt on stdin', async () => {
    const chat = await create();
    const text = 'hello & echo unsafe $(whoami) `cmd` %PATH% "; injected';
    expect((await send(chat, text)).status).toBe(202);
    const launch = launches[0];
    expect(launch?.prompt).toContain(JSON.stringify(text));
    expect(JSON.stringify(launch?.spec)).not.toContain(token);
    expect(launch?.spec.args).not.toContain(text);
    expect(launch?.prompt).toContain('ape-plan-change');
  });

  it('holds a root lock across chats and startup, while different change trees run together', async () => {
    const a = await create();
    const b = await create('planning', 'C-001');
    const c = await create('coding', 'C-002');
    const same = await create('tests', 'C-002');
    const other = await create('fixes', 'C-003');
    const responses = await Promise.all([send(a), send(b)]);
    expect(responses.map((r) => r.status).sort()).toEqual([202, 409]);
    expect((await send(c)).status).toBe(202);
    const busy = await send(same);
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({
      error: "The agent is still working on this. Your words are kept; send them when it's done.",
    });
    expect((await send(other)).status).toBe(202);
    expect(launches.map((l) => l.cwd)).toEqual([
      root,
      join(root, '.ape', 'worktrees', 'C-002'),
      join(root, '.ape', 'worktrees', 'C-003'),
    ]);
    expect((await get(b)).messages).toHaveLength(0);
  });

  it('Stop uses stopTree and keeps the tree locked until close, without falling back', async () => {
    const chat = await create();
    const another = await create();
    await send(chat);
    expect((await call(`/api/chats/${chat.id}/stop`, {})).status).toBe(202);
    expect(stopTree).toHaveBeenCalledExactlyOnceWith(children[0], true);
    expect((await send(another)).status).toBe(409);
    replay(children[0] as ChildProcess, '{"type":"error","message":"not logged in"}', 1);
    expect(children).toHaveLength(1);
    const stopped = await get(chat);
    expect(stopped.state).toBe('idle');
    expect(stopped.messages.filter((message) => !message.end).at(-1)?.text).toBe(
      'You stopped this turn.',
    );
    expect((await send(another)).status).toBe(202);
  });

  it.each([
    ['codex', '{"type":"turn.failed","error":{"message":"401 Unauthorized"}}'],
    [
      'opencode',
      '{"type":"error","error":{"name":"ProviderAuthError","data":{"message":"Authentication required"}}}',
    ],
    [
      'claude',
      '{"type":"result","is_error":true,"errors":["Not logged in"],"session_id":"old-session"}',
    ],
  ] as const)(
    'a signed-out %s assignment yields once to the default with no reused session',
    async (agent, error) => {
      const fallback = agent === 'claude' ? 'codex' : 'claude';
      const work = 'design';
      await writeAgentsFile(root, { ...defaults, default: fallback, work: { [work]: agent } });
      const chat = await create(work);
      await send(chat, 'Do the task.');
      replay(children[0] as ChildProcess, error, 1);
      await vi.waitFor(() => expect(launches[1]?.prompt).toContain('Do the task.'));
      expect(withoutGuard(launches[1]?.spec.args ?? [])).toEqual([
        'exec',
        fallback,
        ...buildArgs(fallback, { folder: root, work }),
      ]);
      expect(launches[1]?.prompt).toContain('Do the task.');
      expect((await send(await create())).status).toBe(409);
      replay(children[1] as ChildProcess, await fixture(fallback));
      const saved = await get(chat);
      expect(saved.state).toBe('idle');
      expect(saved.agent).toBe(fallback);
      expect(saved.messages).toContainEqual(
        expect.objectContaining({
          from: 'system',
          text: `${agentName(fallback)} took over from ${agentName(agent)}.`,
        }),
      );
    },
  );

  it('does not loop on a signed-out default or retry an ordinary failure', async () => {
    const chat = await create();
    await send(chat);
    replay(
      children[0] as ChildProcess,
      '{"type":"result","is_error":true,"errors":["not logged in"]}',
      1,
    );
    expect(children).toHaveLength(1);
    expect((await get(chat)).state).toBe('failed');
    await writeAgentsFile(root, { ...defaults, work: { design: 'codex' } });
    const next = await create('design');
    await send(next);
    replay(
      children[1] as ChildProcess,
      '{"type":"turn.failed","error":{"message":"Rate limit exceeded"}}',
      1,
    );
    expect(children).toHaveLength(2);
    expect((await get(next)).state).toBe('failed');
  });

  it('reports a failed empty/nonzero/spawn-error turn and releases its lock exactly once', async () => {
    const chat = await create();
    await send(chat);
    children[0]?.emit('error', new Error('failed spawn'));
    children[0]?.emit('close', 127);
    expect((await get(chat)).state).toBe('failed');
    expect((await get(chat)).messages.filter((m) => m.detail === 'failed spawn')).toHaveLength(1);
    expect((await send(chat)).status).toBe(202);
    replay(children[1] as ChildProcess, '', 0);
    expect((await get(chat)).state).toBe('failed');
  });

  it('returns 403 for no token or a foreign/missing Origin before storage or launch', async () => {
    const before = vi.mocked(fs.mkdirSync).mock.calls.length;
    for (const options of [
      { token: '' },
      { origin: 'https://foreign.example' },
      { origin: '' },
      { origin: `${origin}.evil` },
    ]) {
      expect((await call('/api/chats', { work: 'loop', page: '' }, options)).status).toBe(403);
    }
    expect(vi.mocked(fs.mkdirSync).mock.calls).toHaveLength(before);
    const chat = await create();
    expect(
      (await call(`/api/chats/${chat.id}/send`, { text: 'Hi' }, { origin: 'null' })).status,
    ).toBe(403);
    expect(
      (await call(`/api/chats/${chat.id}/stop`, {}, { origin: 'https://foreign.example' })).status,
    ).toBe(403);
    expect((await call('/api/chats', undefined, { token: '' })).status).toBe(403);
    expect(start).not.toHaveBeenCalled();
  });

  it.each(['bad%2Fid', '%2e%2e%5coutside', 'UPPER', 'a'.repeat(41)])(
    'rejects bad :id %s before any file access',
    async (id) => {
      const reads = vi.mocked(fs.readFileSync).mock.calls.length;
      const stats = vi.mocked(fs.lstatSync).mock.calls.length;
      for (const suffix of ['', '/send', '/stop']) {
        const response = await call(
          `/api/chats/${id}${suffix}`,
          suffix ? { text: 'Hi' } : undefined,
        );
        expect(response.status).toBe(400);
      }
      expect(vi.mocked(fs.readFileSync).mock.calls).toHaveLength(reads);
      expect(vi.mocked(fs.lstatSync).mock.calls).toHaveLength(stats);
    },
  );

  it('validates bodies, unknown chats and the full decoded text limit', async () => {
    expect((await call('/api/chats', { work: 'wrong', page: '' })).status).toBe(400);
    expect((await call('/api/chats', { work: 'loop', page: 'x'.repeat(41) })).status).toBe(400);
    expect((await call('/api/chats/no-such-chat')).status).toBe(404);
    const chat = await create();
    for (const text of ['', 'x'.repeat(20_001)]) expect((await send(chat, text)).status).toBe(400);
    expect((await send(chat, '\u0000'.repeat(20_000))).status).toBe(202);
  });

  it('honors changed settings, discards another agent’s session and names initial takeovers', async () => {
    const chat = await create('design');
    await send(chat);
    replay(children[0] as ChildProcess, await fixture('claude'));
    await writeAgentsFile(root, { ...defaults, work: { design: 'codex' } });
    await send(chat);
    expect(withoutGuard(launches[1]?.spec.args ?? [])).toEqual([
      'exec',
      'codex',
      ...buildArgs('codex', { folder: root, work: 'design' }),
    ]);
    replay(children[1] as ChildProcess, await fixture('codex'));
    await writeAgentsFile(root, { ...defaults, work: { design: 'vibe' } });
    await send(chat);
    expect(
      (await get(chat)).messages.some((m) => m.text === 'Claude Code took over from Mistral Vibe.'),
    ).toBe(true);
  });

  it('persists a stopped or interrupted turn honestly across engine restarts', async () => {
    const chat = await create();
    await send(chat);
    replay(children[0] as ChildProcess, await fixture('claude'));
    const restored = new ChatEngine(root, { start, detect: async () => ready });
    expect(withTurn(restored.get(chat.id) as Chat)).toEqual(await get(chat));
    const saved = restored.get(chat.id) as Chat;
    saved.state = 'running';
    restored.store.save(saved);
    expect(new ChatEngine(root).get(chat.id)?.state).toBe('failed');
    expect(
      new ChatEngine(root)
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toContain('stopped before');
  });

  it('resumes the default with the person’s message after an initial assignment takeover', async () => {
    await writeAgentsFile(root, { ...defaults, work: { planning: 'vibe' } });
    const chat = await create('planning');
    await send(chat, 'First task');
    replay(children[0] as ChildProcess, await fixture('claude'));
    await send(chat, 'Second task');
    expect(launches[1]?.prompt).toContain('Second task');
    expect(launches[1]?.prompt).not.toContain('First task');
    expect(launches[1]?.spec.args).toContain('--resume');
  });

  it('fails preflight safely when the agent or change worktree is unavailable', async () => {
    const chat = await create('coding', 'C-007');
    const unavailable = new ChatEngine(root, {
      start,
      detect: async () => [{ id: 'claude', state: 'signin' }],
    });
    expect(await unavailable.send(chat.id, 'Build')).toBe(true);
    expect(unavailable.get(chat.id)?.state).toBe('failed');
    expect(
      unavailable
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(t('chat.unavailable', { agent: 'Claude Code' }));
    expect(start).not.toHaveBeenCalled();
    const noTree = new ChatEngine(root, {
      start,
      detect: async () => ready,
      worktree: async () => {
        throw new Error('invalid worktree');
      },
    });
    expect(await noTree.send(chat.id, 'Build')).toBe(true);
    expect(noTree.get(chat.id)?.state).toBe('failed');
    expect(
      noTree
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(t('chat.change'));
    const noStore = new ChatEngine(root, {
      start,
      detect: async () => ready,
      worktree: async () => {
        throw new WorktreeInstallError(
          'chat.install',
          'ERR_PNPM_NO_OFFLINE_TARBALL  left-pad@1.3.0 is missing',
        );
      },
    });
    expect(await noStore.send(chat.id, 'Build')).toBe(true);
    expect(noStore.get(chat.id)?.state).toBe('failed');
    const said = noStore
      .get(chat.id)
      ?.messages.filter((message) => !message.end)
      .at(-1)?.text;
    expect(said).toBe(
      t('chat.install', { reason: 'ERR_PNPM_NO_OFFLINE_TARBALL  left-pad@1.3.0 is missing' }),
    );
    expect(said).toContain('pnpm install --offline');
    const noPnpm = new ChatEngine(root, {
      start,
      detect: async () => ready,
      worktree: async () => {
        throw new WorktreeInstallError('chat.installPnpm');
      },
    });
    expect(await noPnpm.send(chat.id, 'Build')).toBe(true);
    expect(
      noPnpm
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(t('chat.installPnpm'));
    // A Stop during the install ends it, and the turn ends as stopped, not as a failed install.
    let began = false;
    let ended = false;
    const slow = new ChatEngine(root, {
      start,
      detect: async () => ready,
      install: (_cwd, signal) =>
        new Promise((_done, failed) => {
          began = true;
          signal?.addEventListener('abort', () => {
            ended = true;
            failed(new WorktreeInstallError('chat.install', 'killed'));
          });
        }),
      worktree: async (_root, _change, install) => {
        await install?.('tree');
        return 'tree';
      },
    });
    const sent = slow.send(chat.id, 'Build');
    await vi.waitFor(() => expect(began).toBe(true));
    slow.stop(chat.id);
    expect(await sent).toBe(true);
    expect(ended).toBe(true);
    expect(slow.get(chat.id)?.state).toBe('idle');
    expect(
      slow
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(t('chat.stopped'));
    expect(start).not.toHaveBeenCalled();
  });

  it('localizes invalid agent settings instead of exposing the parser’s internal error', async () => {
    const chat = await create();
    await writeAgentsFile(root, defaults);
    await writeFile(join(root, 'plan', 'agents.md'), '---\ndefault: invalid\n---\n');
    await send(chat);
    const saved = await get(chat);
    expect(saved.state).toBe('failed');
    expect(saved.messages.filter((message) => !message.end).at(-1)?.text).toBe(t('chat.failed'));
    expect(JSON.stringify(saved)).not.toContain('agents_file_invalid');
  });

  it('localizes an unknown launch save error without its Node error or paths', async () => {
    const chat = await create();
    const save = engine.store.save.bind(engine.store);
    let count = 0;
    vi.spyOn(engine.store, 'save').mockImplementation((value) => {
      count++;
      if (count === 2 || count === 3) throw new Error(`EACCES: private path ${root}`);
      save(value);
    });
    await send(chat);
    const saved = await get(chat);
    expect(saved.state).toBe('failed');
    expect(saved.messages.filter((message) => !message.end).at(-1)?.text).toBe(t('chat.failed'));
    expect(JSON.stringify(saved)).not.toContain(root);
    expect(JSON.stringify(saved)).not.toContain('EACCES');
    expect(start).not.toHaveBeenCalled();
  });

  it('does not pass a malicious session from child output to a resumed process', async () => {
    const chat = await create();
    await send(chat);
    replay(
      children[0] as ChildProcess,
      '{"type":"result","is_error":false,"session_id":"evil & calc"}',
    );
    const saved = await get(chat);
    expect(saved.state).toBe('failed');
    expect(saved.session).toBeUndefined();
    await send(chat);
    expect(launches[1]?.spec.args).not.toContain('evil & calc');
    expect(launches[1]?.spec.args).not.toContain('--resume');
  });

  it('cancels while discovery is pending without ever launching a child', async () => {
    const chat = await create();
    let release: (found: FoundAgent[]) => void = () => {};
    const pending = new Promise<FoundAgent[]>((resolve) => {
      release = resolve;
    });
    const slow = new ChatEngine(root, { start, detect: () => pending });
    const sending = slow.send(chat.id, 'Task');
    slow.stop(chat.id);
    release(ready);
    expect(await sending).toBe(true);
    expect(start).not.toHaveBeenCalled();
    expect(slow.get(chat.id)?.state).toBe('idle');
  });

  it('parses a slow body before reading, then reserves and re-reads the finished chat', async () => {
    const chat = await create();
    const route = chatRoutes(engine).find((route) => route.path === '/api/chats/:id/send');
    let release: (body: unknown) => void = () => {};
    const body = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const read = vi.spyOn(engine.store, 'get');
    const response = route?.handle({
      req: { headers: { host: new URL(origin).host, origin } } as IncomingMessage,
      params: { id: chat.id },
      body: () => body,
    });
    expect(read).not.toHaveBeenCalled();
    await engine.send(chat.id, 'First task');
    replay(children[0] as ChildProcess, await fixture('claude'));
    const finished = engine.get(chat.id) as Chat;
    release({ text: 'Second task' });
    expect((await response)?.status).toBe(202);
    expect(launches[1]?.spec.args).toContain(finished.session);
    expect(engine.get(chat.id)?.messages).toEqual(expect.arrayContaining(finished.messages));
    expect(
      engine
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe('Second task');
  });

  it('refuses an invalid body before any chat file is read', async () => {
    const chat = await create();
    const reads = vi.mocked(fs.readFileSync).mock.calls.length;
    const stats = vi.mocked(fs.lstatSync).mock.calls.length;
    expect((await send(chat, '')).status).toBe(400);
    expect(vi.mocked(fs.readFileSync).mock.calls).toHaveLength(reads);
    expect(vi.mocked(fs.lstatSync).mock.calls).toHaveLength(stats);
  });

  it('checkpoints messages rather than every stdout line, and retries a transient message save', async () => {
    const chat = await create();
    await send(chat);
    const save = vi.spyOn(engine.store, 'save');
    children[0]?.stdout?.emit('data', Buffer.from('{"type":"metadata"}\n'.repeat(30)));
    expect(save).not.toHaveBeenCalled();
    save.mockImplementationOnce(() => {
      throw new Error('transient save');
    });
    replay(children[0] as ChildProcess, await fixture('claude'));
    const saved = engine.store.get(chat.id);
    expect(saved?.state).toBe('idle');
    expect(saved?.messages.some((m) => m.text === 'Updated the example.')).toBe(true);
    expect(saved?.session).toBeTruthy();
  });

  it.each(['close', 'error', 'exit'] as const)(
    'contains and retries a final save failure from %s',
    async (event) => {
      const chat = await create();
      await send(chat);
      children[0]?.stdout?.emit('data', Buffer.from(await fixture('claude')));
      const save = vi.spyOn(engine.store, 'save').mockImplementationOnce(() => {
        throw new Error('transient save');
      });
      vi.useFakeTimers();
      try {
        expect(() =>
          children[0]?.emit(event, event === 'error' ? new Error('spawn error') : 0),
        ).not.toThrow();
        if (event === 'exit') await vi.advanceTimersByTimeAsync(100);
        expect(save).toHaveBeenCalledTimes(2);
        expect(engine.store.get(chat.id)?.state).toBe(event === 'error' ? 'failed' : 'idle');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('keeps a completed turn after repeated save faults, answers 500 and retries on the next read', async () => {
    const chat = await create();
    await send(chat);
    children[0]?.stdout?.emit('data', Buffer.from(await fixture('claude')));
    const save = vi.spyOn(engine.store, 'save').mockImplementation(() => {
      throw Object.assign(new Error('disk fault'), { code: 'EACCES' });
    });
    expect(() => children[0]?.emit('close', 0)).not.toThrow();
    expect((await call(`/api/chats/${chat.id}`)).status).toBe(500);
    save.mockRestore();
    expect(engine.get(chat.id)?.state).toBe('idle');
    expect(engine.get(chat.id)?.session).toBeTruthy();
    expect((await send(chat)).status).toBe(202);
  });

  it('skips corrupt chats in the list and answers 500 for stored-data or filesystem faults', async () => {
    const chat = await create();
    for (const [id, text] of [
      ['bad-json', '{'],
      ['bad-schema', '{}'],
    ]) {
      const folder = join(root, '.ape', 'chats', id as string);
      await mkdir(folder);
      await writeFile(join(folder, 'chat.json'), text as string);
      expect((await call(`/api/chats/${id}`)).status).toBe(500);
    }
    expect((await (await call('/api/chats')).json()).map((row: Chat) => row.id)).toEqual([chat.id]);
    vi.spyOn(engine.store, 'all').mockImplementationOnce(() => {
      throw new Error('filesystem failure');
    });
    expect((await call('/api/chats')).status).toBe(500);
    vi.spyOn(engine, 'create').mockRejectedValueOnce(new Error('filesystem failure'));
    expect((await call('/api/chats', { work: 'loop', page: '' })).status).toBe(500);
  });

  it('skips symlinked chat folders and chat.json files without reading their targets', async () => {
    const chat = await create();
    const linkedFolder = join(root, '.ape', 'chats', 'folder-link');
    fs.symlinkSync(
      join(root, '.ape', 'chats', chat.id),
      linkedFolder,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const linkedFile = join(root, '.ape', 'chats', 'file-link', 'chat.json');
    await mkdir(dirname(linkedFile));
    await writeFile(linkedFile, '{}');
    // File symlink creation needs privileges on some Windows hosts; model its lstat faithfully.
    const actual = await vi.importActual<typeof fs>('node:fs');
    vi.mocked(fs.lstatSync).mockImplementation((path, options) => {
      const stat = actual.lstatSync(path, options);
      if (stat && String(path) === linkedFile) stat.isSymbolicLink = () => true;
      return stat;
    });
    try {
      const before = vi.mocked(fs.readFileSync).mock.calls.length;
      const response = await call('/api/chats');
      expect(response.status).toBe(200);
      expect((await response.json()).map((row: Chat) => row.id)).toEqual([chat.id]);
      expect(
        vi
          .mocked(fs.readFileSync)
          .mock.calls.slice(before)
          .map(([path]) => String(path)),
      ).not.toContain(linkedFile);
    } finally {
      fs.unlinkSync(linkedFolder);
    }
  });

  it.each(['linux', 'darwin'])(
    'shutdown waits for descendant groups and force-stops survivors on %s',
    async (platform) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      const chat = await create();
      await send(chat);
      Object.defineProperty(process, 'platform', { value: platform });
      vi.spyOn(process, 'kill').mockReturnValue(true);
      vi.useFakeTimers();
      try {
        let finished = false;
        const quitting = engine.shutdown().then(() => {
          finished = true;
        });
        expect(stopTree).toHaveBeenCalledWith(children[0], true, false);
        children[0]?.emit('close', 0); // The group, not its leader, determines whether shutdown waits.
        expect(await engine.send(chat.id, 'Rejected while quitting')).toBe(false);
        await vi.advanceTimersByTimeAsync(2999);
        expect(finished).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await quitting;
        expect(stopTree).toHaveBeenLastCalledWith(children[0], true, true);
      } finally {
        vi.useRealTimers();
        if (descriptor) Object.defineProperty(process, 'platform', descriptor);
      }
    },
  );

  it('shutdown returns early when its POSIX groups are already gone', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
    const chat = await create();
    await send(chat);
    Object.defineProperty(process, 'platform', { value: 'linux' });
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('gone'), { code: 'ESRCH' });
    });
    try {
      await engine.shutdown();
      expect(stopTree).toHaveBeenCalledExactlyOnceWith(children[0], true, false);
    } finally {
      if (descriptor) Object.defineProperty(process, 'platform', descriptor);
    }
  });

  it.each(['linux', 'darwin'])(
    'Stop retries on %s and exit releases a lock without close',
    async (platform) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      const chat = await create();
      await send(chat);
      Object.defineProperty(process, 'platform', { value: platform });
      vi.useFakeTimers();
      try {
        engine.stop(chat.id);
        engine.stop(chat.id);
        expect(stopTree).toHaveBeenCalledTimes(2);
        expect(engine.get(chat.id)?.state).toBe('running');
        children[0]?.emit('exit', null, 'SIGTERM');
        await vi.advanceTimersByTimeAsync(99);
        expect(engine.get(chat.id)?.state).toBe('running');
        await vi.advanceTimersByTimeAsync(1);
        expect(engine.get(chat.id)?.state).toBe('idle');
        expect(await engine.send(chat.id, 'Next task')).toBe(true);
      } finally {
        vi.useRealTimers();
        if (descriptor) Object.defineProperty(process, 'platform', descriptor);
      }
    },
  );
});

describe('Codex image paths', () => {
  const image = { kind: 'image', type: 'image/png', data: 'aGVsbG8=' } as const;

  it.each(['design', 'coding'] as const)(
    'omits a comma-bearing product folder from image arguments for %s turns',
    async (work) => {
      const root = await mkdtemp(join(sandbox, 'product, comma-'));
      if (work === 'coding') await approveCoding(root, 'C-007');
      await writeAgentsFile(root, { ...defaults, default: 'codex' });
      const child = fakeChild();
      const start = vi.fn<Start>(() => child);
      const engine = new ChatEngine(root, {
        start,
        detect: async () => ready,
        worktree: async (base, change) => {
          const path = join(base, '.ape', 'worktrees', change);
          await mkdir(path, { recursive: true });
          return path;
        },
      });
      const chat = await engine.create({ work, page: 'plan', change: 'C-007' });
      expect(await engine.send(chat.id, 'Look', [image, image])).toBe(true);
      const [spec, cwd] = start.mock.calls[0] as Parameters<Start>;
      expect(cwd).toBe(work === 'coding' ? join(root, '.ape', 'worktrees', 'C-007') : root);
      const paths = spec.args.filter((_arg, i) => spec.args[i - 1] === '--image');
      const files = fs.readdirSync(join(root, '.ape', 'chats', chat.id, 'files'));
      expect(paths).toHaveLength(2);
      for (const path of paths) {
        expect(isAbsolute(path)).toBe(false);
        expect(path).not.toContain(',');
        expect(
          files.map((file) =>
            work === 'coding'
              ? join('..', '..', 'chats', chat.id, 'files', file)
              : join('.ape', 'chats', chat.id, 'files', file),
          ),
        ).toContain(path);
        expect(await readFile(resolve(cwd, path), 'utf8')).toBe('hello');
      }
      replay(child, await fixture('codex'));
      await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('idle'), {
        timeout: 90_000,
      });
    },
  );

  it.each([false, true])(
    'refuses a remaining comma with a system message before launching Codex (takeover=%s)',
    async (takeover) => {
      const root = await mkdtemp(join(sandbox, 'comma-refusal-'));
      await writeAgentsFile(root, {
        ...defaults,
        default: 'codex',
        work: takeover ? { design: 'opencode' } : {},
      });
      const child = fakeChild();
      const start = vi.fn(() => child);
      const engine = new ChatEngine(root, { start, detect: async () => ready });
      const chat = await engine.create({ work: 'design', page: 'plan' });
      vi.spyOn(engine.store, 'images').mockReturnValue([
        { path: join(root, 'file,other.png'), type: 'image/png' },
      ]);
      expect(await engine.send(chat.id, 'Look', [image])).toBe(true);
      if (takeover) replay(child, '{"type":"error","error":{"name":"ProviderAuthError"}}', 1);
      await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('failed'));
      expect(start).toHaveBeenCalledTimes(takeover ? 1 : 0);
      const saved = engine.get(chat.id);
      expect(saved?.state).toBe('failed');
      expect(saved?.messages.filter((message) => !message.end).at(-1)).toMatchObject({
        from: 'system',
        text: t('chat.imagePath'),
      });
    },
  );
});

describe('send body streaming limits', () => {
  function request(chunks: () => AsyncGenerator<Buffer>) {
    return {
      req: { [Symbol.asyncIterator]: chunks, iterator: chunks } as unknown as IncomingMessage,
      params: {},
      body: vi.fn(),
    };
  }

  it('stops reading a non-image body at the transcript cap', async () => {
    const pastCap = vi.fn();
    const input = request(async function* () {
      yield Buffer.from('{"text":"Look"}'.padEnd(1_100_000));
      yield Buffer.from(' ');
      pastCap();
      yield Buffer.alloc(2_000_000, ' ');
    });
    await expect(readSendBody(input)).rejects.toThrow('body limit');
    expect(pastCap).not.toHaveBeenCalled();
    expect(input.body).not.toHaveBeenCalled();
  });

  it('recognizes an image MIME marker split across individual chunks', async () => {
    const prefix = '{"text":"Look","attachments":[{"kind":"image","type":"image/png","data":"';
    const input = request(async function* () {
      for (const char of prefix) yield Buffer.from(char);
      yield Buffer.alloc(1_200_000, 'A');
      yield Buffer.from('"}]}');
    });
    expect((await readSendBody(input)).attachments?.[0]).toMatchObject({ kind: 'image' });
  });

  it('still refuses an oversized non-image send that includes a misleading MIME marker', async () => {
    const input = request(async function* () {
      yield Buffer.from(JSON.stringify({ text: 'Look', ignored: 'image/png' }).padEnd(1_100_001));
    });
    await expect(readSendBody(input)).rejects.toThrow('body limit');
  });
});

describe('adapter boundaries and child launch', () => {
  async function imageShim(prefix: string, worktree = false) {
    const root = await mkdtemp(join(sandbox, prefix));
    const external = await mkdtemp(join(sandbox, 'image-cli-'));
    await writeFile(
      join(external, 'codex.cmd'),
      [...Array(9).fill('@shift'), '@echo %9', ''].join('\r\n'),
    );
    const store = new ChatStore(root);
    const chat = store.create({ work: 'design', page: 'plan' }, 'codex');
    const images = store.images(chat.id, [{ kind: 'image', type: 'image/png', data: 'aGVsbG8=' }]);
    const environment = {
      PATH: external,
      SystemRoot: process.env.SystemRoot,
      ComSpec: process.env.ComSpec,
    };
    const start = agentStart(root, environment);
    const cwd = worktree ? join(root, '.ape', 'worktrees', 'C-007') : root;
    await mkdir(cwd, { recursive: true });
    const spec = {
      program: 'pnpm' as const,
      args: [
        'exec',
        'codex',
        ...codexAdapter().buildArgs({
          work: 'design',
          folder: cwd,
          root,
          images: images.map((image) => ({ ...image, path: relative(cwd, image.path) })),
        }),
      ],
      json: true,
    };
    return { root, images, start, spec, environment, cwd };
  }

  it.each([undefined, 'session-1'])(
    'ends Codex image values with --json before stdin when session=%s',
    (session) => {
      const images = [
        { path: 'first.png', type: 'image/png' },
        { path: 'second.webp', type: 'image/webp' },
      ] as const;
      expect(
        codexAdapter().buildArgs({ work: 'design', folder: sandbox, session, images }),
      ).toEqual([
        'exec',
        '--ignore-rules',
        '-c',
        `projects={${JSON.stringify(fs.realpathSync.native(sandbox))}={trust_level="trusted"}}`,
        ...codexFilesystem('design', sandbox).flatMap((value) => ['-c', value]),
        ...(process.platform === 'win32'
          ? [
              '-c',
              'permissions.ape.filesystem.glob_scan_max_depth=16384',
              '-c',
              'allow_login_shell=false',
            ]
          : []),
        '-c',
        CODEX_TURN_SHELL,
        '-c',
        'approval_policy="never"',
        '-c',
        'mcp_servers.ape.enabled=false',
        ...(session ? ['resume'] : []),
        '--image',
        'first.png',
        '--image',
        'second.webp',
        '--json',
        ...(session ? [session] : []),
        '-',
      ]);
    },
  );

  it.skipIf(process.platform !== 'win32')(
    'refuses a generated image path when the product root contains %',
    async () => {
      const { root, images, start, spec } = await imageShim('image % product-');
      spec.args = [
        'exec',
        'codex',
        ...codexAdapter().buildArgs({ work: 'design', images, folder: root }),
      ];
      vi.mocked(spawn).mockReturnValue(fakeChild());
      expect(() => start(spec, root)).toThrow(t('chat.invalid'));
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  it.skipIf(process.platform !== 'win32').each([false, true])(
    'refuses a relative image path through a junctioned files folder (worktree=%s)',
    async (worktree) => {
      const { images, start, spec, cwd } = await imageShim('image-junction-', worktree);
      const folder = dirname(images[0]?.path as string);
      const target = join(await mkdtemp(join(sandbox, 'image-target-')), 'files');
      fs.renameSync(folder, target);
      fs.symlinkSync(target, folder, 'junction');
      vi.mocked(spawn).mockReturnValue(fakeChild());
      try {
        expect(() => start(spec, cwd)).toThrow(t('chat.invalid'));
        expect(spawn).not.toHaveBeenCalled();
      } finally {
        fs.unlinkSync(folder);
      }
    },
  );

  it.skipIf(process.platform !== 'win32')(
    'accepts generated image paths under an 8.3 short-name root',
    async () => {
      const { root, images, environment } = await imageShim('image long product-');
      const cmd = join(process.env.SystemRoot as string, 'System32', 'cmd.exe');
      const actual =
        await vi.importActual<typeof import('node:child_process')>('node:child_process');
      const result = actual.spawnSync(cmd, ['/d', '/c', `for %I in ("${root}") do @echo %~sI`], {
        encoding: 'utf8',
        windowsVerbatimArguments: true,
      });
      expect(result.status).toBe(0);
      const short = result.stdout.trim();
      expect(short.toLowerCase()).not.toBe(root.toLowerCase());
      const stored = images.map(({ path, type }) => ({
        path: relative(short, join(short, path.slice(root.length + 1))),
        type,
      }));
      const start = agentStart(short, environment);
      const child = fakeChild();
      vi.mocked(spawn).mockReturnValue(child);
      expect(
        start(
          {
            program: 'pnpm',
            args: [
              'exec',
              'codex',
              ...codexAdapter().buildArgs({ work: 'design', images: stored, folder: short }),
            ],
            json: true,
          },
          short,
        ),
      ).toBe(child);
      expect(spawn).toHaveBeenCalledOnce();
    },
  );

  it.skipIf(process.platform !== 'win32').each([false, true])(
    'passes relative image paths through a Windows shim under a comma-bearing root (worktree=%s)',
    async (worktree) => {
      const { root, images, start, spec, cwd } = await imageShim('image, & product-', worktree);
      const actual =
        await vi.importActual<typeof import('node:child_process')>('node:child_process');
      vi.mocked(spawn).mockImplementation(actual.spawn);
      const child = start(spec, cwd);
      let output = '';
      child.stdout?.on('data', (chunk) => {
        output += chunk;
      });
      child.stdin?.end();
      const code = await new Promise<number | null>((done, failed) => {
        child.once('error', failed);
        child.once('close', done);
      });
      expect(code).toBe(0);
      expect(output.trim()).toBe(`"${relative(cwd, images[0]?.path as string)}"`);
      for (const path of [join(root, 'other.png'), `${root}\\x%PATH%.png`, 'x & whoami']) {
        expect(() =>
          start(
            {
              program: 'pnpm',
              args: [
                'exec',
                'codex',
                ...codexAdapter().buildArgs({
                  work: 'design',
                  folder: cwd,
                  images: [{ path, type: 'image/png' }],
                }),
              ],
              json: true,
            },
            cwd,
          ),
        ).toThrow();
      }
    },
  );

  it('only displays errors branded by the translated engine error factory', () => {
    expect(chatErrorMessage(chatError('chat.change'))).toBe(t('chat.change'));
    expect(chatErrorMessage(new Error(t('chat.change')))).toBe(t('chat.failed'));
    expect(chatErrorMessage(new Error('agents_file_invalid'))).toBe(t('chat.failed'));
  });
  it('formats system words in Spanish and falls back from a POSIX C locale', () => {
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    expect(t('chat.takeover', { agent: 'claude', asked: 'codex' })).toBe(
      'claude reemplazó a codex.',
    );
    vi.stubEnv('LC_ALL', 'C.UTF-8');
    expect(t('chat.takeover', { agent: 'claude', asked: 'codex' })).toBe(
      'claude took over from codex.',
    );
  });
  it.each([claudeAdapter, codexAdapter, opencodeAdapter])(
    'ignores malformed, unrelated and null JSON lines',
    (factory) => {
      const adapter = factory();
      for (const line of ['not json', 'null', '[]', '{}', '{"type":"future"}'])
        expect(adapter.parse(line)).toEqual([]);
    },
  );

  it('keeps each Codex adapter’s session separate and rejects shell words from any session', () => {
    const a = codexAdapter();
    const b = codexAdapter();
    a.parse('{"type":"thread.started","thread_id":"a"}');
    b.parse('{"type":"thread.started","thread_id":"b"}');
    expect(a.parse('{"type":"turn.completed"}')).toEqual([{ kind: 'done', session: 'a' }]);
    expect(b.parse('{"type":"turn.completed"}')).toEqual([{ kind: 'done', session: 'b' }]);
    for (const id of ['bad & cmd', '-option', '%PATH%', 'x\ny', 'x"y', 'a/b']) {
      expect(() => safeSession(id)).toThrow();
      expect(() => buildArgs('claude', { session: id })).toThrow();
    }
    expect(() => buildArgs('vibe', {})).toThrow();
  });

  it('recognizes OpenCode’s structured sign-out even without a sign-in phrase', () => {
    expect(
      opencodeAdapter().parse(
        '{"type":"error","error":{"name":"ProviderAuthError","data":{"message":"Missing configuration"}}}',
      ),
    ).toEqual([{ kind: 'error', message: 'Missing configuration', signedOut: true }]);
  });

  it('spawns an absolute CLI with fixed args, piped stdin and the person’s filtered environment', async () => {
    const child = fakeChild();
    vi.mocked(spawn).mockReturnValue(child);
    const root = await mkdtemp(join(sandbox, 'launch-'));
    const bin = await mkdtemp(join(sandbox, 'external-'));
    const file = join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude');
    await writeFile(file, '', { mode: 0o755 });
    await writeFile(
      join(root, '.env'),
      'UNRELATED_SERVER_CREDENTIAL=private\nexport PRODUCT_EXTRA="multiple\nlines"\n',
    );
    const environment = {
      PATH: bin,
      APE_UI_TOKEN: token,
      ape_other: 'private',
      UNRELATED_SERVER_CREDENTIAL: 'private',
      PRODUCT_EXTRA: 'private',
      ANTHROPIC_API_KEY: 'own-key',
      OPENAI_API_KEY: 'own-key',
      CLAUDE_CONFIG_DIR: 'cli',
      CODEX_HOME: 'cli',
      OPENCODE_CONFIG: 'cli',
      HTTPS_PROXY: 'proxy',
      NODE_EXTRA_CA_CERTS: 'certs',
      TMPDIR: 'temp',
      SHELL: 'shell',
      USER: 'person',
      noDefaultCurrentDirectoryInExePath: '0',
    };
    const start = agentStart(root, environment);
    const args = ['exec', 'claude', ...buildArgs('claude', {})];
    expect(start({ program: 'pnpm', args, json: true }, root)).toBe(child);
    expect(spawn).toHaveBeenCalledWith(
      fs.realpathSync(file),
      args.slice(2),
      expect.objectContaining({
        cwd: root,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    );
    const options = vi.mocked(spawn).mock.calls.at(-1)?.[2];
    expect(JSON.stringify(options)).not.toContain(token);
    expect(JSON.stringify(options)).not.toContain('private');
    expect(options).toMatchObject({
      env: {
        NoDefaultCurrentDirectoryInExePath: '1',
        HTTPS_PROXY: 'proxy',
        ANTHROPIC_API_KEY: 'own-key',
        OPENAI_API_KEY: 'own-key',
        CLAUDE_CONFIG_DIR: 'cli',
        CODEX_HOME: 'cli',
        OPENCODE_CONFIG: 'cli',
        NODE_EXTRA_CA_CERTS: 'certs',
        TMPDIR: 'temp',
        SHELL: 'shell',
        USER: 'person',
      },
    });
    expect(turnEnvironment(environment, root)).not.toHaveProperty('PRODUCT_EXTRA');
    expect(turnEnvironment(environment, root)).not.toHaveProperty(
      'noDefaultCurrentDirectoryInExePath',
    );
  });

  it('gives a turn none of the ways pnpm and Node reach the product’s own code', async () => {
    const root = await mkdtemp(join(sandbox, 'run-vars-'));
    const env = turnEnvironment(
      {
        PATH: '',
        NODE_PATH: join(root, 'node_modules'),
        NODE_OPTIONS: `--require ${join(root, 'x.js')}`,
        npm_config_registry: 'r',
        npm_package_name: 'p',
        INIT_CWD: root,
        PNPM_SCRIPT_SRC_DIR: root,
        HTTPS_PROXY: 'proxy',
      },
      root,
    );
    for (const value of Object.values(env)) expect(String(value)).not.toContain(root);
    expect(env).not.toHaveProperty('npm_config_registry');
    expect(env.HTTPS_PROXY).toBe('proxy');
  });

  it.each(['claude', 'codex', 'opencode'] as const)(
    'allows only the OpenCode config from a spec overlay when launching %s',
    async (agent) => {
      const child = fakeChild();
      vi.mocked(spawn).mockReturnValue(child);
      const root = await mkdtemp(join(sandbox, 'overlay-'));
      const bin = await mkdtemp(join(sandbox, 'external-'));
      const file = join(bin, process.platform === 'win32' ? `${agent}.exe` : agent);
      await writeFile(file, '', { mode: 0o755 });
      await writeFile(
        join(root, '.env'),
        'PRODUCT_SECRET=fixture\nOPENCODE_CONFIG_CONTENT=fixture\n',
      );
      const source = {
        PATH: bin,
        APE_UI_TOKEN: 'fixture',
        PRODUCT_SECRET: 'fixture',
        OPENCODE_CONFIG_CONTENT: 'product-config',
        HTTPS_PROXY: 'proxy',
        ANTHROPIC_API_KEY: 'own-key',
      };
      const env = {
        APE_UI_TOKEN: 'reintroduced',
        ape_other: 'reintroduced',
        PRODUCT_SECRET: 'reintroduced',
        product_secret: 'reintroduced',
        NODE_OPTIONS: '--require=product.cjs',
        NODE_PATH: root,
        npm_config_registry: 'reintroduced',
        INIT_CWD: root,
        PNPM_SCRIPT_SRC_DIR: root,
        PATH: root,
        NoDefaultCurrentDirectoryInExePath: '0',
        FORCE_COLOR: '1',
        NO_COLOR: '0',
        HTTPS_PROXY: 'replacement',
        ANTHROPIC_API_KEY: 'replacement',
        OPENCODE_CONFIG_CONTENT: '{"permission":{"edit":{"*plan/agents.md":"deny"}}}',
        opencode_config_content: 'wrong-case',
      };
      const start = agentStart(root, source);
      expect(
        start({ program: 'pnpm', args: ['exec', agent, '--version'], json: true, env }, root),
      ).toBe(child);
      expect(vi.mocked(spawn).mock.calls.at(-1)?.[2]?.env).toEqual({
        ...turnEnvironment(source, root),
        ...(agent === 'opencode' ? { OPENCODE_CONFIG_CONTENT: env.OPENCODE_CONFIG_CONTENT } : {}),
      });
    },
  );
});

describe('worktree creation', () => {
  it('makes a branch from a change filename once, reuses it and preserves dirty files', async () => {
    const root = await mkdtemp(join(sandbox, 'git-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    git('init', '-q');
    await mkdir(join(root, 'plan', 'changes'), { recursive: true });
    await writeFile(join(root, '.gitignore'), '.ape/\n');
    await writeFile(join(root, 'plan', 'changes', 'C-007-example-change.md'), '# Example');
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=NUL',
      'commit',
      '-qm',
      'fixture',
    );
    const tree = await ensureWorktree(root, 'C-007');
    expect(tree).toBe(join(root, '.ape', 'worktrees', 'C-007'));
    expect(
      execFileSync('git', ['branch', '--show-current'], { cwd: tree, encoding: 'utf8' }).trim(),
    ).toBe('change/C-007-example-change');
    await writeFile(join(tree, 'dirty.txt'), 'keep me');
    expect(await ensureWorktree(root, 'C-007')).toBe(tree);
    expect(await readFile(join(tree, 'dirty.txt'), 'utf8')).toBe('keep me');
    expect(workingTree(root, { work: 'validation', change: 'C-007' })).toBe(root);
    await expect(ensureWorktree(root, '../outside')).rejects.toThrow();
    await expect(ensureWorktree(root, 'C-999')).rejects.toThrow();
    git('worktree', 'remove', '--force', tree);
    // A previously created branch is attached again; it is never reset or recreated.
    expect(await ensureWorktree(root, 'C-007')).toBe(tree);
    execFileSync('git', ['checkout', '-qb', 'unexpected'], { cwd: tree });
    await expect(ensureWorktree(root, 'C-007')).rejects.toThrow();
    git('worktree', 'remove', '--force', tree);
  });

  /** A committed product repository with one change file, its hooks off. */
  async function product(name: string, files: Record<string, string>) {
    const root = await mkdtemp(join(sandbox, name));
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-q');
    await mkdir(join(root, 'plan', 'changes'), { recursive: true });
    for (const [file, text] of Object.entries(files)) await writeFile(join(root, file), text);
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=NUL',
      'commit',
      '-qm',
      'fixture',
    );
    return { root, git };
  }

  it('installs a product worktree from the store once, before its turn, and names a failed install', async () => {
    const { root, git } = await product('install-', {
      '.gitignore': '.ape/\nnode_modules/\n',
      'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      'plan/changes/C-008-installed-change.md': '# Installed',
    });
    const tree = join(root, '.ape', 'worktrees', 'C-008');
    const refused: Install = async () => {
      throw new WorktreeInstallError('chat.install', 'ERR_PNPM_NO_OFFLINE_TARBALL');
    };
    // A store without the packages: the worktree is made, the install's error comes back as it is.
    await expect(ensureWorktree(root, 'C-008', refused)).rejects.toBeInstanceOf(
      WorktreeInstallError,
    );
    // pnpm leaves node_modules/.pnpm after a failed install; the next turn tries again, in the
    // worktree, and one whose install finished isn't installed twice.
    await mkdir(join(tree, 'node_modules', '.pnpm'), { recursive: true });
    const calls: string[] = [];
    const install: Install = async (cwd) => {
      calls.push(cwd);
      await writeFile(join(cwd, 'node_modules', '.modules.yaml'), 'layoutVersion: 5\n');
    };
    expect(await ensureWorktree(root, 'C-008', install)).toBe(tree);
    expect(await ensureWorktree(root, 'C-008', install)).toBe(tree);
    expect(calls).toEqual([tree]);
    git('worktree', 'remove', '--force', tree);
  });

  it('never installs a worktree without a lockfile', async () => {
    const { root, git } = await product('nolock-', {
      '.gitignore': '.ape/\n',
      'plan/changes/C-009-plain-change.md': '# Plain',
    });
    const install = vi.fn<Install>(async () => {});
    const tree = await ensureWorktree(root, 'C-009', install);
    expect(install).not.toHaveBeenCalled();
    git('worktree', 'remove', '--force', tree);
  });

  it('refuses a symlinked chat directory before reading outside it', async () => {
    const root = await mkdtemp(join(sandbox, 'links-'));
    const other = await mkdtemp(join(sandbox, 'outside-'));
    await mkdir(join(root, '.ape'));
    fs.symlinkSync(
      other,
      join(root, '.ape', 'chats'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    expect(() => new ChatStore(root).get('chat-1')).toThrow();
    fs.unlinkSync(join(root, '.ape', 'chats'));
  });
});

describe('external CLI resolution and process groups', () => {
  it.each([false, true])(
    'an external node shim cannot find product node through PATH (turn=%s)',
    async (json) => {
      const root = await mkdtemp(join(sandbox, 'shim-product-'));
      const internal = join(root, 'node_modules', '.bin');
      const external = await mkdtemp(join(sandbox, 'shim-external-'));
      const alias = join(external, 'product-bin');
      await mkdir(internal, { recursive: true });
      const windows = process.platform === 'win32';
      await writeFile(
        join(internal, windows ? 'node.cmd' : 'node'),
        windows
          ? '@echo planted>planted.txt\r\n@echo planted\r\n'
          : '#!/bin/sh\nprintf planted\n: > planted.txt\n',
        { mode: 0o755 },
      );
      await writeFile(
        join(external, windows ? 'claude.cmd' : 'claude'),
        windows
          ? '@node --version\r\n'
          : '#!/usr/bin/env node\nprocess.stdout.write(process.version);\n',
        { mode: 0o755 },
      );
      fs.symlinkSync(internal, alias, windows ? 'junction' : 'dir');
      try {
        const actual =
          await vi.importActual<typeof import('node:child_process')>('node:child_process');
        vi.mocked(spawn).mockImplementation(actual.spawn);
        const start = agentStart(root, {
          PATH: [internal, alias, external, dirname(process.execPath)].join(delimiter),
          SystemRoot: process.env.SystemRoot,
          ComSpec: process.env.ComSpec,
        });
        const child = start({ program: 'pnpm', args: ['exec', 'claude', '--version'], json }, root);
        let output = '';
        child.stdout?.on('data', (chunk) => {
          output += chunk;
        });
        child.stdin?.end();
        const code = await new Promise<number | null>((done, failed) => {
          child.once('error', failed);
          child.once('close', done);
        });
        expect(code).toBe(0);
        expect(output.trim()).toBe(process.version);
        expect(fs.existsSync(join(root, 'planted.txt'))).toBe(false);
        const call = vi.mocked(spawn).mock.calls.at(-1);
        const options = call?.[windows ? 1 : 2] as { env: NodeJS.ProcessEnv };
        expect(options.env.PATH).not.toContain(internal);
        expect(options.env.PATH).not.toContain(alias);
      } finally {
        fs.unlinkSync(alias);
      }
    },
  );

  it.skipIf(process.platform !== 'win32')(
    'rejects 8.3 and namespace spellings of product PATH folders',
    async () => {
      const root = await mkdtemp(join(sandbox, 'windows-long-product-'));
      const external = await mkdtemp(join(sandbox, 'windows-external-'));
      await writeFile(join(root, 'claude.cmd'), '@echo planted\r\n');
      await writeFile(join(external, 'claude.cmd'), '@echo trusted\r\n');
      const cmd = join(process.env.SystemRoot as string, 'System32', 'cmd.exe');
      const short = execFileSync(cmd, ['/d', '/c', `for %I in ("${root}") do @echo %~sI`], {
        encoding: 'utf8',
      }).trim();
      for (const spelling of [short, `\\\\?\\${root}`]) {
        const env = { PATH: [spelling, external].join(delimiter) };
        expect(resolveAgent('claude', root, env)).toBe(
          fs.realpathSync.native(join(external, 'claude.cmd')),
        );
        expect(turnEnvironment(env, root).PATH).toBe(fs.realpathSync.native(external));
      }
    },
  );

  it('skips relative PATH, product folders and aliases into the product, and pins the external file', async () => {
    const root = await mkdtemp(join(sandbox, 'resolver-product-'));
    const internal = join(root, 'bin');
    const external = await mkdtemp(join(sandbox, 'resolver-external-'));
    const alias = join(external, 'product-alias');
    await mkdir(internal);
    const name = process.platform === 'win32' ? 'claude.cmd' : 'claude';
    await writeFile(join(internal, name), 'planted', { mode: 0o755 });
    await writeFile(join(external, name), 'trusted', { mode: 0o755 });
    fs.symlinkSync(internal, alias, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      const env = { PATH: ['', '.', root, internal, alias, external].join(delimiter) };
      expect(resolveAgent('claude', root, env)).toBe(fs.realpathSync(join(external, name)));
      const launch = agentStart(root, { ...env, SystemRoot: process.env.SystemRoot });
      env.PATH = internal;
      vi.mocked(spawn).mockReturnValue(fakeChild());
      launch({ program: 'pnpm', args: ['exec', 'claude', '--version'], json: false }, root);
      expect(String(vi.mocked(spawn).mock.calls.at(-1)?.[0])).toContain(external);
      expect(() =>
        agentStart(root, { PATH: internal })(
          { program: 'pnpm', args: ['exec', 'claude', '--version'], json: false },
          root,
        ),
      ).toThrow(t('chat.unavailable', { agent: 'Claude Code' }));
    } finally {
      fs.unlinkSync(alias);
    }
  });

  it('finds an agent installed after the launcher was created on its original path', async () => {
    const parent = await mkdtemp(join(sandbox, 'late-agent-'));
    const root = join(parent, 'product');
    const external = join(parent, 'tools');
    await mkdir(root);
    const source = { PATH: [root, external].join(delimiter) };
    const start = agentStart(root, source);
    const spec = { program: 'pnpm' as const, args: ['exec', 'codex', '--version'], json: false };
    const name = process.platform === 'win32' ? 'codex.exe' : 'codex';
    await writeFile(join(root, name), '', { mode: 0o755 });
    expect(() => start(spec, root)).toThrow(t('chat.unavailable', { agent: 'Codex' }));
    source.PATH = root;
    await mkdir(external);
    await writeFile(join(external, name), '', { mode: 0o755 });
    const child = fakeChild();
    vi.mocked(spawn).mockReturnValue(child);
    expect(start(spec, root)).toBe(child);
    expect(vi.mocked(spawn).mock.calls.at(-1)?.[0]).toBe(
      fs.realpathSync.native(join(external, name)),
    );
  }, 120_000);

  it.skipIf(process.platform !== 'win32')(
    'never runs a planted claude.cmd in the working tree (real cmd.exe)',
    async () => {
      const root = await mkdtemp(join(sandbox, 'planted-product-'));
      const tree = join(root, '.ape', 'worktrees', 'C-001');
      const external = await mkdtemp(join(sandbox, 'trusted cli & tools-'));
      await mkdir(tree, { recursive: true });
      await writeFile(join(tree, 'claude.cmd'), '@echo planted>planted.txt\r\n@exit /b 99\r\n');
      await writeFile(join(external, 'claude.cmd'), '@echo 2.2.0\r\n');
      const actual =
        await vi.importActual<typeof import('node:child_process')>('node:child_process');
      vi.mocked(spawn).mockImplementation(actual.spawn);
      const start = agentStart(root, {
        PATH: [tree, external].join(delimiter),
        SystemRoot: process.env.SystemRoot,
        ComSpec: process.env.ComSpec,
      });
      const child = start(
        { program: 'pnpm', args: ['exec', 'claude', '--version'], json: false },
        tree,
      );
      let output = '';
      child.stdout?.on('data', (chunk) => {
        output += chunk;
      });
      const code = await new Promise<number | null>((done, failed) => {
        child.once('error', failed);
        child.once('close', done);
      });
      expect(code).toBe(0);
      expect(output.trim()).toBe('2.2.0');
      expect(fs.existsSync(join(tree, 'planted.txt'))).toBe(false);
    },
  );

  it.each(['linux', 'darwin'])(
    'signals a detached group and escalates on %s, preserving ordinary runner Stop',
    async (platform) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      const runner =
        await vi.importActual<typeof import('./commands/ui/runner.ts')>('./commands/ui/runner.ts');
      const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
      const root = await mkdtemp(join(sandbox, 'posix-product-'));
      const external = await mkdtemp(join(sandbox, 'posix-external-'));
      await writeFile(join(external, 'claude'), '', { mode: 0o755 });
      Object.defineProperty(process, 'platform', { value: platform });
      vi.useFakeTimers();
      try {
        const child = fakeChild();
        vi.mocked(spawn).mockReturnValue(child);
        agentStart(root, { PATH: external })(
          { program: 'pnpm', args: ['exec', 'claude', '-p'], json: true },
          root,
        );
        expect(vi.mocked(spawn).mock.calls.at(-1)?.[2]).toMatchObject({ detached: true });
        runner.stopTree(child, true);
        expect(kill).toHaveBeenLastCalledWith(-123456789, 'SIGTERM');
        Object.assign(child, { exitCode: 0 }); // Descendants may outlive their group leader.
        runner.stopTree(child, true);
        expect(kill).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(3000);
        expect(kill).toHaveBeenLastCalledWith(-123456789, 'SIGKILL');
        runner.stopTree(child, true, true);
        expect(kill).toHaveBeenLastCalledWith(-123456789, 'SIGKILL');
        const ordinary = fakeChild();
        runner.stopTree(ordinary);
        expect(ordinary.kill).toHaveBeenCalledExactlyOnceWith();
        kill.mockImplementation(() => {
          throw Object.assign(new Error('gone'), { code: 'ESRCH' });
        });
        expect(() => runner.stopTree(child, true)).not.toThrow();
        await vi.advanceTimersByTimeAsync(3000);
      } finally {
        vi.useRealTimers();
        if (descriptor) Object.defineProperty(process, 'platform', descriptor);
      }
    },
  );

  it.skipIf(process.platform !== 'win32')(
    'retains Windows taskkill /T /F for process trees',
    async () => {
      const runner =
        await vi.importActual<typeof import('./commands/ui/runner.ts')>('./commands/ui/runner.ts');
      const child = fakeChild();
      runner.stopTree(child, true);
      expect(spawnSync).toHaveBeenCalledWith('taskkill', ['/pid', '123456789', '/T', '/F'], {
        stdio: 'ignore',
      });
    },
  );
});

describe('workbench exit handling', () => {
  it.each(['SIGINT', 'SIGTERM', 'SIGHUP'])(
    '%s waits for shutdown before exit and ignores a repeated signal',
    async (signal) => {
      const host = Object.assign(new EventEmitter(), { exit: vi.fn() });
      let done: () => void = () => {};
      const pending = new Promise<void>((resolve) => {
        done = resolve;
      });
      const options = {
        close: vi.fn(),
        release: vi.fn(),
        stop: vi.fn(() => pending),
        force: vi.fn(),
      };
      installShutdown(options, host);
      host.emit(signal);
      // Still listened to: a repeat never reaches Node's default handler.
      expect(host.listenerCount(signal)).toBe(1);
      host.emit('SIGTERM');
      host.emit('SIGHUP');
      expect(options.close).toHaveBeenCalledOnce();
      expect(options.release).toHaveBeenCalledOnce();
      expect(options.stop).toHaveBeenCalledOnce();
      expect(host.exit).not.toHaveBeenCalled();
      done();
      await pending;
      await Promise.resolve();
      expect(host.exit).toHaveBeenCalledExactlyOnceWith(0);
      host.emit('exit', 0);
      expect(options.force).toHaveBeenCalledOnce();
    },
  );

  it('force-stops tracked turns during an abrupt Node exit', () => {
    const host = Object.assign(new EventEmitter(), { exit: vi.fn() });
    const options = {
      close: vi.fn(),
      release: vi.fn(),
      stop: vi.fn(async () => {}),
      force: vi.fn(),
    };
    installShutdown(options, host);
    host.emit('exit', 1);
    expect(options.force).toHaveBeenCalledOnce();
    expect(options.stop).not.toHaveBeenCalled();
  });
});

describe("a resumed chat's prompt", () => {
  const at = new Date(0).toISOString();
  const message = (from: 'you' | 'agent', text: string, by?: string) => ({
    from,
    text,
    at,
    ...(by ? { by } : {}),
  });
  const history = (messages: ReturnType<typeof message>[]) => {
    const chat = { work: 'design', page: 'prototype', session: 's-1', messages };
    const prompt = composePrompt(chat as unknown as Parameters<typeof composePrompt>[0]);
    return JSON.parse(prompt.split('Conversation: ')[1]?.trim() ?? '[]');
  };

  it('drops legacy hosted comments and what the session already has', () => {
    expect(
      history([
        message('you', 'Make the list.'),
        message('agent', 'Working on it.'),
        message('you', 'The header is too tall.', 'Dee'),
        message('agent', 'Done.'),
        message('you', 'Now the empty state.'),
      ]),
    ).toEqual([{ from: 'you', text: 'Now the empty state.' }]);
  });
});

describe('the skill for a page chat', () => {
  it.each([
    ['prototype', 'design', 'ape-prototype'],
    ['brand', 'design', 'ape-design-system'],
    ['journeys', 'planning', 'ape-plan-change'],
    ['prototype', 'planning', 'ape-plan-change'],
  ] as const)('names the %s page skill for %s work', (page, work, skill) => {
    const chat = { page, work, messages: [] } as unknown as Parameters<typeof composePrompt>[0];
    expect(composePrompt(chat)).toContain(`and the ${skill} skill.`);
  });
});
