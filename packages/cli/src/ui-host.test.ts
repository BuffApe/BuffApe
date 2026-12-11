import { type ChildProcess, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import * as os from 'node:os';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import {
  ChatEngine,
  chatRoutes,
  coreRoutes,
  createUiServer,
  listenLocal,
  pageScript,
  Runner,
  type SignIn,
  Stack,
  type Start,
  studioRoutes,
  studioState,
  type UiIdentity,
  type UiRoute,
} from '@buffcore/cli/workbench';
import {
  RIGHTS,
  studioStateSchema,
  type Viewer,
  viewerSchema,
} from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readAgentsFile } from './commands/agents-file.ts';
import { brandFingerprint } from './commands/ui/brand-approval.ts';
import { localViewer, startLocalViewer } from './commands/ui/local-viewer.ts';
import { writeBrand } from './test/brand-fixture.ts';
import { promptText } from './test/prompt-text.ts';

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, userInfo: vi.fn(actual.userInfo) };
});

type TestMergeTools = {
  git: (root: string, args: string[]) => Promise<string>;
  check: (root: string, change: string) => Promise<boolean>;
};
const mergeMocks = vi.hoisted(() => ({
  action:
    vi.fn<
      (
        root: string,
        change: string,
        tools?: TestMergeTools,
      ) => Promise<{ ok: boolean; commit?: string }>
    >(),
  check: vi.fn(async (_root: string, _change: string) => false),
}));
vi.mock('./commands/change-merge.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    defaultMergeTools: { ...(actual.defaultMergeTools as object), check: mergeMocks.check },
    mergeOne: mergeMocks.action,
  };
});

const base = resolve('.ape/br35a-host-tests');
const folders: string[] = [];
const servers: Server[] = [];
const reviewer: Viewer = { name: 'Rae Reviewer', role: 'reviewer', rights: ['comment'] };
const machine = { name: 'The host machine', short: 'the host' };
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const put = (root: string, file: string, text: string) => {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), text);
};
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
};

async function fixture(
  hosted = true,
  adapter?: SignIn,
  omitToken = false,
  extraRoutes: UiRoute[] = [],
) {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  folders.push(root);
  git(root, 'init', '-b', 'main', '-q');
  git(root, 'config', 'user.name', 'Local Person');
  git(root, 'config', 'user.email', 'local@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  put(root, '.gitignore', '.ape/\n');
  put(root, 'buffcore.config.ts', 'export default {};');
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  commit(root);
  let identity: UiIdentity | null = { viewer: reviewer, machine };
  const signIn = vi.fn(
    adapter ?? (async (req) => (req.headers.authorization === 'session' ? identity : null)),
  );
  const start = vi.fn<Start>(() => {
    throw new Error('A comment must never run an agent');
  });
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
  });
  const chat = engine.store.create({ work: 'design', page: 'prototype' }, 'claude');
  const options = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root, start),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const run = vi.spyOn(options.runner, 'run').mockImplementation((_id, _spec, onEnd) => {
    onEnd?.();
    return true;
  });
  const routes = [
    ...studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
    ...chatRoutes(engine),
    ...extraRoutes,
  ];
  const server = createUiServer({
    ...options,
    ...(omitToken ? {} : { token: 'run-token' }),
    script: () => pageScript(root),
    ...(hosted ? { signIn } : {}),
    routes,
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (path: string, body?: unknown, headers?: Record<string, string | undefined>) =>
    new Promise<Pick<Response, 'status' | 'json'>>((done, fail) => {
      const req = request(
        `http://127.0.0.1:${port}${path}`,
        {
          method: body === undefined ? 'GET' : 'POST',
          headers: Object.fromEntries(
            Object.entries({
              authorization: 'session',
              origin: `http://127.0.0.1:${port}`,
              ...headers,
            }).filter(([, value]) => value !== undefined),
          ),
        },
        (res) => {
          let text = '';
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () =>
            done({ status: res.statusCode ?? 0, json: async () => JSON.parse(text) }),
          );
        },
      );
      req.on('error', fail);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  return {
    root,
    call,
    signIn,
    engine,
    chat,
    start,
    options,
    routes,
    run,
    setIdentity: (next: UiIdentity | null) => {
      identity = next;
    },
  };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const root of folders.splice(0)) {
    if (!resolve(root).startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true });
  }
  vi.restoreAllMocks();
  mergeMocks.action.mockReset();
  mergeMocks.check.mockClear();
  vi.mocked(os.userInfo).mockClear();
  vi.unstubAllEnvs();
});

describe('hosted release approval', () => {
  const deploy = {
    id: 'deploy',
    server: { destination: 'owner@192.0.2.10', addressKind: 'network', address: '192.0.2.10' },
  };

  it('uses the host viewer as signer and deploys only after that person signs', async () => {
    const f = await fixture();
    const viewer: Viewer = {
      name: 'Hosted Owner',
      email: 'hosted@example.test',
      role: 'owner',
      rights: ['approve:release'],
    };
    f.setIdentity({ viewer, machine });
    expect((await f.call('/api/run', deploy)).status).toBe(409);
    expect(f.run).not.toHaveBeenCalled();
    const signed = await f.call('/api/approve', { kind: 'release' });
    expect(signed.status).toBe(201);
    expect(await signed.json()).toMatchObject({
      kind: 'release',
      signatures: [{ by: viewer.email, commit: git(f.root, 'rev-parse', 'HEAD') }],
    });
    expect((await f.call('/api/run', deploy)).status).toBe(202);
    expect(f.run).toHaveBeenCalledTimes(1);
    put(f.root, 'later.txt', 'later');
    commit(f.root);
    expect((await f.call('/api/run', deploy)).status).toBe(409);
    expect(f.run).toHaveBeenCalledTimes(1);
  });

  it('grants no release right from a machine, owner role or body, even with an existing signature', async () => {
    const f = await fixture();
    f.setIdentity({ viewer: { ...reviewer, rights: ['approve:release'] }, machine });
    expect((await f.call('/api/approve', { kind: 'release' })).status).toBe(201);
    f.setIdentity({ viewer: { ...reviewer, role: 'owner', rights: ['build'] }, machine });
    for (const [path, body] of [
      ['/api/approve', { kind: 'release', rights: 'all' }],
      ['/api/run', deploy],
    ] as const) {
      const refused = await f.call(path, body);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ right: 'approve:release' });
    }
    expect(f.run).not.toHaveBeenCalled();
  });

  it('refuses a hosted signer outside the committed release rule without running anything', async () => {
    const f = await fixture();
    put(f.root, 'plan/approvals.md', '---\nrelease: {kind: one, of: [owner@example.test]}\n---\n');
    commit(f.root);
    f.setIdentity({
      viewer: { ...reviewer, email: 'outsider@example.test', rights: ['approve:release'] },
      machine,
    });
    const refused = await f.call('/api/approve', { kind: 'release' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: 'This person is not named by the approval rule.',
    });
    expect((await f.call('/api/run', deploy)).status).toBe(409);
    expect(f.run).not.toHaveBeenCalled();
  });
});

describe('host viewer contract', () => {
  it('accepts all rights or the twelve exact rights, never arbitrary rights', () => {
    expect(RIGHTS).toEqual([
      'approve:brand',
      'approve:prototype',
      'approve:release',
      'approve:money',
      'approve:data',
      'approve:plan',
      'build',
      'comment',
      'settings',
      'read:chats',
      'read:agents',
      'read:runs',
    ]);
    for (const rights of ['all', [], RIGHTS])
      expect(viewerSchema.safeParse({ ...reviewer, rights }).success).toBe(true);
    for (const rights of ['owner', ['approve:places'], ['admin'], null])
      expect(viewerSchema.safeParse({ ...reviewer, rights }).success).toBe(false);
    expect(viewerSchema.safeParse({ ...reviewer, name: '' }).success).toBe(false);
  });

  it('publishes the server and host types at the workbench subpath in source and dist', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(pkg.exports['./workbench']).toBe('./src/commands/ui/server.ts');
    expect(pkg.publishConfig.exports['./workbench']).toBe('./dist/commands/ui/server.js');
  });

  it('assembles the studio and its script using only the public workbench entry', async () => {
    const f = await fixture();
    put(f.root, 'dist/ui/page.js', 'fixtureStudio();');
    expect(await pageScript(f.root)).toBe('fixtureStudio();');
    expect((await f.call('/page.js')).status).toBe(200);
    expect((await f.call('/api/studio')).status).toBe(200);
    const posts = [...coreRoutes({ ...f.options, script: async () => '' }), ...f.routes].filter(
      ({ method }) => method === 'POST',
    );
    expect(posts.length).toBeGreaterThan(10);
    for (const route of posts) expect(route.right, route.path).toBeDefined();
  });

  it('validates the optional viewer email', () => {
    expect(viewerSchema.parse({ ...reviewer, email: 'reviewer@example.test' }).email).toBe(
      'reviewer@example.test',
    );
    expect(viewerSchema.safeParse({ ...reviewer, email: 'invalid' }).success).toBe(false);
  });
});

describe('the host signs in every API request', () => {
  it.each([
    ['/api/run', { id: 'verify' }],
    ['/api/approve', { kind: 'release' }],
    ['/api/worktree', { change: 'C-001', action: 'catch-up' }],
    ['/api/merge', { change: 'C-001' }],
    ['/api/merge/withdraw', { change: 'C-001' }],
    ['/api/approve', { kind: 'brand', direction: 'soft' }],
  ])('requires an own Origin for every hosted POST to %s', async (path, body) => {
    const f = await fixture();
    f.setIdentity({ viewer: { ...reviewer, rights: 'all' } });
    for (const origin of ['https://evil.example.test', undefined]) {
      const response = await f.call(path, body, { origin, 'content-type': 'text/plain' });
      expect(response.status).toBe(403);
    }
    expect(f.run).not.toHaveBeenCalled();
    expect(mergeMocks.action).not.toHaveBeenCalled();
    expect(git(f.root, 'status', '--porcelain')).toBe('');
  });

  it.each([
    ['deploy', 'approve:release', ['build']],
    ['deploy:ignored', 'approve:release', ['build']],
    ['server-setup', 'settings', ['build']],
    ['server-setup:ignored', 'settings', ['build']],
    ['verify', 'build', ['approve:release', 'settings']],
  ] as const)('checks the command-specific right for %s', async (id, right, otherRights) => {
    const f = await fixture();
    const body = {
      id,
      server: {
        destination: 'host@example.test',
        addressKind: 'domain',
        address: 'app.example.test',
      },
    };
    f.setIdentity({ viewer: { ...reviewer, rights: [...otherRights] } });
    const refusal = await f.call('/api/run', body);
    expect(refusal.status).toBe(403);
    expect(await refusal.json()).toMatchObject({ right });
    expect(f.run).not.toHaveBeenCalled();
    f.setIdentity({ viewer: { ...reviewer, rights: [right] } });
    if (id.startsWith('deploy'))
      expect((await f.call('/api/approve', { kind: 'release' })).status).toBe(201);
    expect((await f.call('/api/run', body)).status).toBe(202);
    expect(f.run).toHaveBeenCalledExactlyOnceWith(
      id,
      expect.any(Object),
      ...(id.startsWith('deploy') ? [expect.any(Function)] : []),
    );
  });

  it('closes hosted POSTs without a declared right even to an all-rights viewer', async () => {
    const handle = vi.fn(() => ({ status: 202, body: { ok: true } }));
    const f = await fixture(true, undefined, false, [
      { method: 'POST', path: '/api/undeclared', handle },
    ]);
    for (const rights of [[], 'all'] as const) {
      f.setIdentity({ viewer: { ...reviewer, rights: rights === 'all' ? 'all' : [] } });
      expect((await f.call('/api/undeclared', {})).status).toBe(403);
    }
    expect(handle).not.toHaveBeenCalled();
  });

  it('keeps local and hosted state working when the uid has no user entry', async () => {
    vi.stubEnv('LANG', 'en');
    vi.stubEnv('LC_ALL', 'en');
    const user = vi.mocked(os.userInfo);
    for (let i = 0; i < 2; i++)
      user.mockImplementationOnce(() => {
        throw new Error('No passwd entry');
      });
    const host = await fixture();
    expect((await host.call('/api/studio')).status).toBe(200);
    expect(await studioState(host.root, host.options, async () => [])()).not.toHaveProperty(
      'viewer',
    );
    expect(user).not.toHaveBeenCalled();
    const local = await fixture(false);
    // The studio names its local viewer by the repository's Git identity (SFX), read from its start.
    startLocalViewer(local.root);
    await localViewer(local.root, { name: 'x', role: 'owner', rights: 'all' }, { waitMs: 60_000 });
    for (const [path, named] of [
      ['/api/state', { name: 'This computer' }],
      ['/api/studio', { name: 'Local Person', email: 'local@example.test' }],
    ] as const) {
      const response = await local.call(path, undefined, { 'x-ape-token': 'run-token' });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ viewer: { ...named, rights: 'all' } });
    }
    expect(user).toHaveBeenCalledTimes(2);
  });

  it('needs no run token configured for a host', async () => {
    const f = await fixture(true, undefined, true);
    expect((await f.call('/api/state')).status).toBe(200);
    expect(f.signIn).toHaveBeenCalledOnce();
    f.setIdentity({ viewer: reviewer });
    for (const path of ['/api/studio', '/api/state'])
      expect(await (await f.call(path)).json()).not.toHaveProperty('machine');
  });

  it('accepts the host HTTPS origin and refuses foreign origins and invalid comments', async () => {
    const f = await fixture();
    f.setIdentity({ viewer: { ...reviewer, own: true }, machine });
    const path = `/api/chats/${f.chat.id}/comments`;
    const own = { host: 'host.example.test', origin: 'https://host.example.test' };
    expect((await f.call(path, { text: 'A review note' }, own)).status).toBe(202);
    expect(
      (
        await f.call(
          path,
          { text: 'A second note' },
          { ...own, origin: 'https://evil.example.test' },
        )
      ).status,
    ).toBe(403);
    for (const text of ['', 'x'.repeat(20_001)])
      expect((await f.call(path, { text })).status).toBe(400);
    expect((await f.call('/api/chats/missing/comments', { text: 'note' })).status).toBe(404);
    expect(f.engine.store.get(f.chat.id)?.messages).toHaveLength(1);
    expect(f.start).not.toHaveBeenCalled();
  });

  it('translates the host errors and local machine name in Spanish', async () => {
    vi.stubEnv('LANG', 'es');
    vi.stubEnv('LC_ALL', 'es');
    const f = await fixture();
    expect(await (await f.call('/api/merge', { change: 'C-001' })).json()).toEqual({
      error: 'Esta acción requiere el permiso build.',
      right: 'build',
    });
    f.setIdentity(null);
    expect(await (await f.call('/api/state')).json()).toEqual({
      error: 'Inicia sesión a través del anfitrión para usar el estudio.',
    });
    const local = await fixture(false);
    expect(
      await (await local.call('/api/state', undefined, { 'x-ape-token': 'run-token' })).json(),
    ).toMatchObject({ machine: { name: 'Este equipo', short: 'Este equipo' } });
  });

  it('lets a reviewer read state and persist comments without running an agent', async () => {
    const f = await fixture();
    for (const path of ['/api/state', '/api/studio']) {
      const response = await f.call(path);
      expect(response.status).toBe(200);
      const state = await response.json();
      expect(state).toMatchObject({ viewer: reviewer, machine });
      if (path === '/api/studio')
        expect(studioStateSchema.pick({ viewer: true }).parse(state).viewer).toEqual(reviewer);
    }
    expect(
      (await f.call('/api/comments', { page: 'prototype', text: 'Please move the save action.' }))
        .status,
    ).toBe(201);
    expect(f.engine.store.get(f.chat.id)?.messages).toEqual([]);
    expect(f.start).not.toHaveBeenCalled();
    expect(f.signIn).toHaveBeenCalledTimes(3);
  });

  it.each([false, true])(
    'excludes reviewer comments and legacy chat comments from the next agent prompt (resumed=%s)',
    async (resumed) => {
      const f = await fixture();
      if (resumed) {
        f.chat.session = 'existing-session';
        f.engine.store.saveRetry(f.chat);
      }
      expect(
        (await f.call('/api/comments', { page: 'prototype', text: 'Review this placement.' }))
          .status,
      ).toBe(201);
      f.chat.messages.push({
        from: 'you',
        by: reviewer.name,
        text: 'Review this placement.',
        at: new Date().toISOString(),
      });
      f.engine.store.saveRetry(f.chat);
      expect(f.start).not.toHaveBeenCalled();
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
      }) as unknown as ChildProcess;
      let prompt = '';
      child.stdin?.on('data', (chunk) => {
        prompt += chunk;
      });
      f.start.mockImplementation(() => child);
      f.setIdentity({ viewer: { name: 'Builder', role: 'builder', rights: ['build'] } });
      try {
        expect(
          (await f.call(`/api/chats/${f.chat.id}/send`, { text: 'Continue with the review.' }))
            .status,
        ).toBe(202);
        const history = JSON.parse(promptText(prompt).split('Conversation: ')[1]?.trim() ?? '[]');
        expect(history).not.toContainEqual({
          from: 'comment',
          by: reviewer.name,
          text: 'Review this placement.',
        });
        expect(history).toContainEqual({ from: 'you', text: 'Continue with the review.' });
      } finally {
        child.emit('close', 0);
      }
    },
  );

  it.each([
    ['money', 'approve:money'],
    ['plan', 'approve:plan'],
    ['places', 'approve:data'],
  ] as const)('lets the holder of %s approval rights past the guard', async (kind, right) => {
    const f = await fixture();
    f.setIdentity({ viewer: { ...reviewer, rights: [right] } });
    const response = await f.call('/api/approve', { kind });
    expect(response.status).toBe(400); // These approval handlers have not shipped yet.
    expect(await response.json()).not.toHaveProperty('right');
  });

  it.each([
    ['/api/merge', { change: 'C-001' }, 'build'],
    ['/api/merge/withdraw', { change: 'C-001' }, 'build'],
    ['/api/worktree', { change: 'C-001', action: 'remove' }, 'build'],
    ['/api/worktree', { change: 'C-001', action: 'catch-up' }, 'build'],
    ['/api/chats', { work: 'design', page: 'prototype' }, 'build'],
    ['/api/chats/example/send', { text: 'Run this' }, 'build'],
    ['/api/chats/example/stop', {}, 'build'],
    ['/api/run', { id: 'verify' }, 'build'],
    ['/api/stack', { action: 'start' }, 'build'],
    ['/api/level', { level: 'auto' }, 'settings'],
    ['/api/brand/icon', { data: 'AAAA' }, 'build'],
    ['/api/agents', { role: 'loop', agent: 'codex' }, 'settings'],
    ...['brand', 'prototype', 'release', 'money', 'plan', 'places'].map(
      (kind): [string, unknown, string] => [
        '/api/approve',
        { kind },
        `approve:${kind === 'places' ? 'data' : kind}`,
      ],
    ),
  ])('refuses a reviewer at %s with %j, naming %s', async (path, body, right) => {
    const f = await fixture();
    const action = mergeMocks.action;
    const response = await f.call(path as string, body);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: expect.any(String), right });
    expect(f.start).not.toHaveBeenCalled();
    expect(f.options.runner.run).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
    expect(git(f.root, 'status', '--porcelain')).toBe('');
  });

  it('refuses null sign-in even with the right token, and signs in unknown API requests', async () => {
    const f = await fixture();
    f.setIdentity(null);
    for (const path of ['/api/state', '/api/missing']) {
      expect((await f.call(path, undefined, { 'x-ape-token': 'run-token' })).status).toBe(401);
    }
    expect(
      (
        await f.call(
          '/api/level',
          { level: 'auto' },
          { authorization: '', 'x-ape-token': 'run-token' },
        )
      ).status,
    ).toBe(401);
    expect(f.signIn).toHaveBeenCalledTimes(3);
  });

  it.each(['throw', 'invalid'])('fails closed for an adapter that returns %s', async (mode) => {
    const f = await fixture(true, async () => {
      if (mode === 'throw') throw new Error('Private adapter detail');
      return { viewer: { ...reviewer, rights: ['admin'] } } as unknown as UiIdentity;
    });
    const response = await f.call('/api/state', undefined, { 'x-ape-token': 'run-token' });
    expect(response.status).toBe(401);
    expect(JSON.stringify(await response.json())).not.toContain('Private adapter detail');
  });

  it('rereads rights, carries machine changes and never infers rights from a role or body', async () => {
    const f = await fixture();
    f.setIdentity({ viewer: { ...reviewer, role: 'owner', rights: [] } });
    expect(
      (await f.call(`/api/chats/${f.chat.id}/comments`, { text: 'note', rights: 'all' })).status,
    ).toBe(403);
    expect((await f.call('/api/level', { level: 'auto', viewer: { rights: 'all' } })).status).toBe(
      403,
    );
    f.setIdentity({
      viewer: { name: 'Sam Settings', role: 'builder', rights: ['settings'] },
      machine: { name: 'New machine', short: 'new' },
    });
    expect((await f.call('/api/level', { level: 'auto' })).status).toBe(202);
    expect((await f.call('/api/agents', { role: 'loop', agent: 'codex' })).status).toBe(202);
    expect(await readAgentsFile(f.root)).toMatchObject({ default: 'codex', level: 'auto' });
    expect(await (await f.call('/api/studio')).json()).toMatchObject({
      viewer: { name: 'Sam Settings', rights: ['settings'] },
      machine: { name: 'New machine' },
    });
    f.setIdentity({ viewer: reviewer, machine });
    expect((await f.call('/api/level', { level: 'auto' })).status).toBe(403);
  });

  it('accepts a host address and ignores the local token once the host signs in', async () => {
    const f = await fixture();
    expect(
      (
        await f.call('/api/state', undefined, {
          host: 'workbench.example.test',
          'x-ape-token': 'wrong',
        })
      ).status,
    ).toBe(200);
    expect(f.signIn.mock.calls[0]?.[0].headers.host).toBe('workbench.example.test');
  });

  it('keeps simultaneous viewers isolated', async () => {
    const f = await fixture(true, async (req) => {
      const name = req.headers.authorization === 'builder' ? 'Builder' : 'Reviewer';
      await new Promise((done) => setTimeout(done, name === 'Builder' ? 20 : 1));
      return { viewer: { name, role: name, rights: name === 'Builder' ? ['build'] : ['comment'] } };
    });
    const responses = await Promise.all(
      ['builder', 'reviewer'].map((authorization) =>
        f.call('/api/state', undefined, { authorization }),
      ),
    );
    expect((await responses[0]?.json())?.viewer).toMatchObject({
      name: 'Builder',
      rights: ['build'],
    });
    expect((await responses[1]?.json())?.viewer).toMatchObject({
      name: 'Reviewer',
      rights: ['comment'],
    });
  });

  it('leaves local loopback, token and every right intact', async () => {
    const f = await fixture(false);
    expect((await f.call('/api/state')).status).toBe(403);
    expect(
      (await f.call('/api/state', undefined, { 'x-ape-token': 'run-token', host: 'evil.test' }))
        .status,
    ).toBe(403);
    const response = await f.call('/api/studio', undefined, { 'x-ape-token': 'run-token' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      viewer: { rights: 'all' },
      machine: { name: expect.any(String), short: expect.any(String) },
    });
    expect(f.signIn).not.toHaveBeenCalled();
  });
});

describe('the person signs approvals and merges', () => {
  it('allows approve:prototype and signs the immutable record as the viewer', async () => {
    const f = await fixture();
    const source = git(f.root, 'rev-parse', 'HEAD');
    put(
      f.root,
      `prototype/snapshots/${source}/report.json`,
      JSON.stringify({
        commit: source,
        createdAt: '2026-11-03T12:00:00.000Z',
        design: 'one',
        scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
        problems: [],
      }),
    );
    put(f.root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
    commit(f.root);
    const digest = (file: string) =>
      createHash('sha256')
        .update(readFileSync(join(f.root, file)))
        .digest('hex');
    put(
      f.root,
      'prototype/versions/C-001.json',
      JSON.stringify({
        change: 'C-001',
        versions: [
          {
            version: 1,
            commit: source,
            report: digest(`prototype/snapshots/${source}/report.json`),
            data: digest(`prototype/snapshots/${source}/data.json`),
            design: 'one',
            why: 'First',
            at: '2026-11-03T12:00:00.000Z',
          },
        ],
      }),
    );
    commit(f.root);
    git(f.root, 'config', 'user.email', '');
    const viewer: Viewer = {
      name: 'Priya Prototype',
      role: 'reviewer',
      rights: ['approve:prototype'],
    };
    f.setIdentity({ viewer, machine });
    const response = await f.call('/api/approve', {
      kind: 'prototype',
      change: 'C-001',
      version: 1,
    });
    expect(response.status).toBe(201);
    const record = await response.json();
    expect(record.approved.approval.signatures[0]).toMatchObject({
      by: viewer.name,
      commit: source,
    });
    expect(JSON.parse(readFileSync(join(f.root, 'prototype/versions/C-001.json'), 'utf8'))).toEqual(
      record,
    );
    const denied = await f.call('/api/approve', { kind: 'brand', direction: 'soft' });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ right: 'approve:brand' });
  });

  it.each([['approve:brand'], 'all'] as const)(
    'allows %j to sign the brand with the host name',
    async (rights) => {
      const f = await fixture();
      f.setIdentity({
        viewer: {
          name: 'Blair Brand',
          role: 'reviewer',
          rights: rights === 'all' ? 'all' : [...rights],
        },
      });
      writeBrand(f.root, 'soft');
      const response = await f.call('/api/approve', {
        kind: 'brand',
        direction: 'soft',
        fingerprint: await brandFingerprint(f.root, 'soft'),
      });
      expect(response.status).toBe(201);
      expect((await response.json()).signatures[0].by).toBe('Blair Brand');
    },
  );

  it.each([undefined, 'morgan@example.test'])(
    'uses the viewer name and email %s only for their merge',
    async (email) => {
      const f = await fixture();
      f.setIdentity({
        viewer: {
          name: 'Morgan Merger',
          role: 'builder',
          rights: ['build'],
          ...(email ? { email } : {}),
        },
      });
      const action = mergeMocks.action.mockImplementation(async (root, _change, tools) => {
        expect(tools).toBeDefined();
        await tools?.git(root, [
          '-c',
          'commit.gpgsign=false',
          'commit',
          '--allow-empty',
          '-qm',
          'merge fixture',
        ]);
        return { ok: true, commit: git(root, 'rev-parse', 'HEAD') };
      });
      const response = await f.call('/api/merge', { change: 'C-001' });
      expect(response.status).toBe(200);
      expect(action).toHaveBeenCalledOnce();
      expect(git(f.root, 'show', '-s', '--format=%an|%cn|%ae|%ce', 'HEAD')).toBe(
        `Morgan Merger|Morgan Merger|${email ?? 'local@example.test'}|${email ?? 'local@example.test'}`,
      );
      expect(git(f.root, 'config', 'user.name')).toBe('Local Person');
      expect(git(f.root, 'config', 'user.email')).toBe('local@example.test');
      expect((await f.call(`/api/chats/${f.chat.id}/comments`, { text: 'comment' })).status).toBe(
        403,
      );
    },
  );

  it('reuses the shared merge check', async () => {
    const f = await fixture();
    f.setIdentity({ viewer: { ...reviewer, rights: ['build'] } });
    mergeMocks.action.mockImplementation(async (root, change, tools) => {
      expect(tools?.check).toBe(mergeMocks.check);
      return { ok: (await tools?.check(root, change)) ?? false };
    });
    expect((await f.call('/api/merge', { change: 'C-001' })).status).toBe(409);
    expect(mergeMocks.check).toHaveBeenCalledExactlyOnceWith(f.root, 'C-001');
  });
});
