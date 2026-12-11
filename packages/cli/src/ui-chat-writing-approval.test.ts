import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Viewer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { t as prototypeT } from './commands/prototype/messages.ts';
import {
  approveVersion,
  pickVersion,
  readVersions,
  recordVersion,
} from './commands/prototype/versions.ts';
import {
  ChatEngine,
  chatRoutes,
  createUiServer,
  type HostApproval,
  listenLocal,
  Stack,
} from './commands/ui/server.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';
import { brandDesign } from './test/brand-fixture.ts';

/** FU67: every chat that writes in a change's worktree (coding, tests, fixes) needs the approval. */
const token = 'fu67-test-token';
const viewer = {
  name: 'Sending person',
  email: 'person@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
} satisfies Viewer;
const servers: Server[] = [];
const engines: ChatEngine[] = [];

async function prototype(root: string) {
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  const source = commit(root);
  put(
    root,
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: '1970-01-01T00:00:00.000Z',
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit(root);
  await recordVersion(root, 'C-001', 'Fixture version');
  commit(root);
}

/** Only version 1 is approved, in the product's own file (local) or by the host (hosted). */
const hostApproval: HostApproval = async ({ artifact, viewer: who }) =>
  artifact.version?.version === 1
    ? {
        allowed: true,
        approval: {
          kind: artifact.kind,
          signatures: [
            {
              by: who.email ?? who.name,
              at: new Date().toISOString(),
              commit: artifact.commit,
              fingerprint: artifact.fingerprint,
            },
          ],
        },
      }
    : { allowed: false, code: 'host_policy_refused' };

const denied: HostApproval = async () => ({ allowed: false, code: 'host_policy_refused' });

async function fixture(hosted: boolean, approved = true) {
  const root = product('guide');
  await prototype(root);
  if (approved && !hosted) approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
  let child: ChildProcess;
  const start = vi.fn(() => {
    child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    return child;
  });
  const worktree = vi.fn(async (base: string, change: string) => {
    const path = join(base, '.ape/worktrees', change);
    await mkdir(path, { recursive: true });
    return path;
  });
  const engine = new ChatEngine(root, {
    start,
    worktree,
    detect: async () => [
      { id: 'claude', state: 'ready' },
      { id: 'opencode', state: 'ready' },
    ],
  });
  engines.push(engine);
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { all: () => ({}) } as never,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    routes: chatRoutes(engine),
    ...(hosted
      ? { signIn: async () => ({ viewer }), approval: approved ? hostApproval : denied }
      : { token }),
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = async (path: string, body: unknown) => {
    const response = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: {
        origin: url,
        'content-type': 'application/json',
        ...(hosted ? { authorization: 'sender' } : { 'x-ape-token': token }),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const send = async (work: string, change = 'C-001') => {
    const chat = (await call('/api/chats', { page: 'work', work, change })).body;
    return { id: chat.id as string, sent: await resend(chat.id) };
  };
  const resend = (id: string) => call(`/api/chats/${id}/send`, { text: 'Go on' });
  const draft = () => {
    const record = readVersions(root, 'C-001');
    record.versions.push({ ...pickVersion(record, 1), version: 2 });
    put(root, 'prototype/versions/C-001.json', JSON.stringify(record));
    commit(root);
  };
  const finishTurn = async (id: string) => {
    child.stdout?.emit(
      'data',
      readFileSync(new URL('./fixtures/chat/claude.jsonl', import.meta.url), 'utf8'),
    );
    child.emit('close', 0);
    await vi.waitFor(() => expect(engine.get(id)?.state).toBe('idle'));
  };
  const branches = () => git(root, 'branch', '--list', 'change/*');
  return {
    child: () => child,
    root,
    engine,
    start,
    worktree,
    send,
    resend,
    draft,
    finishTurn,
    branches,
  };
}

afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.shutdown();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

const modes = [
  { mode: 'local', hosted: false },
  { mode: 'hosted', hosted: true },
] as const;
const writing = ['tests', 'fixes'] as const;

describe.each(modes)('a change-writing chat through the $mode server', ({ hosted }) => {
  it.each(writing)(
    'refuses a %s chat with no approval: no branch, no worktree, no launch, and its words shown',
    async (work) => {
      const f = await fixture(hosted, false);
      const { id, sent } = await f.send(work);
      const words = prototypeT('prototype.noApproval', { change: 'C-001' });
      expect(sent).toEqual({ status: 409, body: { error: words } });
      expect(f.worktree).not.toHaveBeenCalled();
      expect(f.start).not.toHaveBeenCalled();
      expect(existsSync(join(f.root, '.ape/worktrees/C-001'))).toBe(false);
      expect(f.branches()).toBe('');
      const chat = f.engine.get(id);
      expect(chat?.state).toBe('failed');
      expect(chat?.messages.at(-1)).toMatchObject({ from: 'system', text: words });
    },
    30_000,
  );

  it.each(writing)(
    'runs a %s chat in the change worktree once the current version is approved',
    async (work) => {
      const f = await fixture(hosted);
      const { sent } = await f.send(work);
      expect(sent.status).toBe(202);
      expect(f.worktree).toHaveBeenCalledTimes(1);
      expect(f.start).toHaveBeenCalledTimes(1);
    },
    30_000,
  );

  it.each(writing)(
    'does not let the approval of an older draft authorize the current one in a %s chat',
    async (work) => {
      const f = await fixture(hosted);
      f.draft();
      const { sent } = await f.send(work);
      expect(sent.status).toBe(409);
      expect(f.worktree).not.toHaveBeenCalled();
      expect(f.start).not.toHaveBeenCalled();
    },
    30_000,
  );

  it.each(writing)(
    'checks a resumed %s turn again, so a new draft stops it',
    async (work) => {
      const f = await fixture(hosted);
      const { id, sent } = await f.send(work);
      expect(sent.status).toBe(202);
      await f.finishTurn(id);
      f.draft();
      expect((await f.resend(id)).status).toBe(409);
      expect(f.start).toHaveBeenCalledTimes(1);
    },
    30_000,
  );

  it.each(['coding', ...writing])(
    'runs a %s chat for a change with no screens with no approval at all',
    async (work) => {
      const f = await fixture(hosted, false);
      // A change with no screens has no prototype versions.
      rmSync(join(f.root, 'prototype/versions/C-001.json'));
      put(
        f.root,
        'plan/changes/C-001-notes.md',
        '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: extension\ntouches: {}\nnoScreens: true\ndoneWhen: [pnpm test]\n---\nNotes.\n',
      );
      commit(f.root);
      const { sent } = await f.send(work);
      expect(sent.status).toBe(202);
      expect(f.worktree).toHaveBeenCalledTimes(1);
      expect(f.start).toHaveBeenCalledTimes(1);
    },
    30_000,
  );

  it.each(['planning', 'validation'])(
    'leaves a %s chat for a change free: it does not write in the change worktree',
    async (work) => {
      const f = await fixture(hosted);
      const { sent } = await f.send(work);
      expect(sent.status).toBe(202);
      expect(f.worktree).not.toHaveBeenCalled();
    },
    30_000,
  );
});

it.each(['en', 'es'])(
  'says the refusal in its own sentence in %s',
  async (locale) => {
    vi.stubEnv('LANG', locale);
    vi.stubEnv('LC_ALL', '');
    const f = await fixture(false, false);
    const { id } = await f.send('fixes');
    const words = prototypeT('prototype.noApproval', { change: 'C-001' });
    expect(f.engine.get(id)?.messages.at(-1)?.text).toBe(words);
    expect(words).toBe(
      locale === 'es'
        ? 'C-001 no tiene una versión del prototipo aprobada.'
        : 'C-001 has no approved prototype version.',
    );
  },
  30_000,
);

it('gives the refusal on a takeover too, when the draft changed since the first launch', async () => {
  const f = await fixture(false);
  await writeAgentsFile(f.root, { default: 'claude', work: { fixes: 'opencode' }, level: 'guide' });
  const { id, sent } = await f.send('fixes');
  expect(sent.status).toBe(202);
  f.draft();
  f.child().stdout?.emit('data', '{"type":"error","error":{"name":"ProviderAuthError"}}');
  f.child().emit('close', 1);
  await vi.waitFor(() => expect(f.engine.get(id)?.state).toBe('failed'));
  const words = f.engine
    .get(id)
    ?.messages.filter((m) => !m.end)
    .map((m) => m.text);
  expect(words).toContain('Claude Code took over from OpenCode.');
  // The new draft (v2) waits for approval beside v1's: the refusal says so.
  expect(words?.at(-1)).toBe('A newer version (v2) is recorded and waits for approval.');
  expect(f.start).toHaveBeenCalledTimes(1);
}, 30_000);
