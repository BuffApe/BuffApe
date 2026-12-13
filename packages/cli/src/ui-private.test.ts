import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import {
  type Chat,
  commentSchema,
  type StudioState,
  studioStateSchema,
  type Viewer,
} from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readableFields } from './commands/ui/access.ts';
import { composePrompt } from './commands/ui/chat/prompt.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { HostLevel, SignIn, UiIdentity } from './commands/ui/host.ts';
import type { UiRoute } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { coreRoutes, createUiServer, listenLocal, stateAccess } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioAccess, studioRoutes } from './commands/ui/studio-routes.ts';

const base = resolve('.ape/br56a-private-tests');
const roots: string[] = [];
const servers: Server[] = [];
const reviewer: Viewer = { name: 'Rae Reviewer', role: 'owner', rights: ['comment'] };
const machine = { name: 'Seat machine', short: 'seat' };
const outside = { issues: { source: 'Tracker', read: async () => ({ topics: [] }) } };

function fixtureData() {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  writeFileSync(join(root, '.gitignore'), '.ape/\n');
  const start = vi.fn(() => {
    throw new Error('No agent runs for a review');
  });
  const engine = new ChatEngine(root, { start, detect: async () => [] });
  const chat = engine.store.create({ page: 'prototype', work: 'design' }, 'claude');
  const options = {
    product: 'Fixture',
    token: 'local-token',
    script: async () => '',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root, start),
    plan: () => ({ changes: [], seeds: ['minimal'], prototypeHome: true }),
  };
  const state: StudioState = {
    product: { name: 'Fixture', branch: 'main' },
    appUrl: '',
    agents: { file: null, found: [{ id: 'claude', state: 'ready' }] },
    stack: options.stack.info(),
    runs: { verify: { state: 'passed' } },
    release: { commit: 'a'.repeat(40), required: true, state: 'unknown' },
    committedLevel: 'guide',
    effectiveLevel: 'guide',
    neverAsk: true,
    seeds: ['minimal'],
    versions: [],
    chats: [{ id: chat.id, title: chat.title, state: chat.state, agent: chat.agent }],
    work: { worktrees: [], clashes: [], merging: null },
    plan: { brief: null, milestones: [], changes: [], journeys: [], brand: null },
    platforms: { ios: { on: true }, android: { on: false } },
    appIcon: { bytes: 1, fingerprint: 'a'.repeat(64) },
    stale: [{ fact: 'work' as const, ageSeconds: 7 }],
  };
  return { root, start, engine, chat, options, state };
}

// Only a host level option adds these to /api/studio.
const hostOnly = new Set(['level', 'levelCommit']);

async function fixture(hosted = true, extra: UiRoute[] = [], level?: HostLevel) {
  const data = fixtureData();
  const { root, state, engine, options } = data;
  if (level) state.levelCommit = 'b'.repeat(40);
  let identity: UiIdentity = { viewer: reviewer, machine };
  const signIn: SignIn = async () => identity;
  const routes = [...studioRoutes(root, async () => state), ...chatRoutes(engine), ...extra];
  const server = createUiServer({
    ...options,
    contained: true,
    routes,
    ...(hosted ? { signIn, outside } : {}),
    ...(level ? { level } : {}),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (path: string, body?: unknown, headers?: Record<string, string>) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: `http://127.0.0.1:${port}`, 'x-ape-token': 'local-token', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    ...data,
    call,
    routes: [...coreRoutes(options), ...routes],
    setViewer: (viewer: Viewer) => {
      identity = { viewer, machine };
    },
  };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true });
  }
  vi.unstubAllEnvs();
});

describe('private studio reads', () => {
  it('classifies every GET served by core, studio and chat routes', async () => {
    const { routes } = await fixture();
    expect(
      Object.fromEntries(
        routes
          .filter((r) => r.method === 'GET')
          .map((r) => [r.path, r.right ?? r.readable ?? 'own']),
      ),
    ).toEqual({
      '/api/state': true,
      '/api/studio': true,
      '/api/prototype/scenes': 'build',
      '/api/outside': 'read:runs',
      '/api/prototype/comp': 'read:runs',
      '/api/prototype/comp/picture/:name': 'read:runs',
      '/api/brand/icon': 'read:runs',
      '/api/merge/preview/:change': 'read:runs',
      '/api/comments': 'own',
      '/api/chats': 'read:chats',
      '/api/chats/:id': 'read:chats',
      '/api/studio/sources': 'read:chats',
      '/api/version': 'own',
      '/api/heart': 'own',
      '/api/usage': 'own',
      '/api/usage/log': 'own',
      '/api/report': 'own',
    });
    expect(routes.find((route) => route.path === '/api/prototype/scenes')).toMatchObject({
      right: 'build',
      readable: true,
      origin: true,
    });
    const outsideRead = routes.find((route) => route.path === '/api/outside');
    expect(outsideRead).toMatchObject({ right: 'read:runs', origin: true });
    expect(outsideRead).not.toHaveProperty('readable');
    expect(routes.find((route) => route.path === '/api/merge/hold')).toMatchObject({
      method: 'POST',
      right: 'settings',
      own: true,
      origin: true,
    });
    expect(Object.keys(studioAccess).sort()).toEqual(Object.keys(studioStateSchema.shape).sort());
    const f = await fixture(false);
    const body = await (await f.call('/api/state')).json();
    expect(Object.keys(stateAccess).sort()).toEqual(Object.keys(body).sort());
  });

  it('leaves private keys out entirely when a host grants only comment', async () => {
    const f = await fixture();
    const scenes = await f.call('/api/prototype/scenes');
    expect(scenes.status).toBe(403);
    expect(await scenes.json()).toEqual({ error: expect.any(String), right: 'build' });
    expect(await (await f.call('/api/studio')).json()).toEqual({
      viewer: reviewer,
      machine,
      contained: true,
      hostLaunched: false,
      product: f.state.product,
      appUrl: '',
      plan: f.state.plan,
      versions: [],
      outside: { issues: { source: outside.issues.source } },
    });
    expect(await (await f.call('/api/state')).json()).toEqual({
      viewer: reviewer,
      machine,
      product: 'Fixture',
      changes: [],
      prototypeHome: true,
    });
    for (const path of ['/api/chats', `/api/chats/${f.chat.id}`]) {
      const res = await f.call(path);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: expect.any(String), right: 'read:chats' });
    }
    expect((await f.call('/api/comments')).status).toBe(403);
  });

  it.each(['read:chats', 'read:agents', 'read:runs'] as const)(
    'opens only the fields named by %s',
    async (right) => {
      const f = await fixture();
      f.setViewer({ ...reviewer, rights: [right] });
      const body = await (await f.call('/api/studio')).json();
      for (const [key, access] of Object.entries(studioAccess))
        expect(Object.hasOwn(body, key), key).toBe(
          !hostOnly.has(key) && (access === true || access === right),
        );
      const state = await (await f.call('/api/state')).json();
      expect(Object.hasOwn(state, 'stack')).toBe(right === 'read:runs');
      expect(Object.hasOwn(state, 'seeds')).toBe(right === 'read:runs');
      expect(Object.hasOwn(state, 'runs')).toBe(right === 'read:runs');
      for (const path of ['/api/chats', `/api/chats/${f.chat.id}`])
        expect((await f.call(path)).status).toBe(right === 'read:chats' ? 200 : 403);
    },
  );

  it('keeps places from a change checkout behind the worktree read right', async () => {
    const f = await fixture();
    const change = {
      id: 'C-123',
      title: 'Notes',
      milestone: 'First',
      type: 'feature',
      dependsOn: [],
      touches: [],
      branch: 'change/C-123-notes',
      state: 'started' as const,
    };
    const places = {
      revision: 'a'.repeat(64),
      grants: [
        {
          extension: 'notes',
          package: '@sample/notes',
          host: 'tabs:work',
          reads: [],
          approved: false,
        },
      ],
    };
    const plan = f.state.plan;
    if (!plan) throw new Error('Missing plan fixture');
    plan.changes = [{ ...change, places }];
    const planBody = studioStateSchema.pick({ plan: true });
    const limited = planBody.parse(await (await f.call('/api/studio')).json());
    expect(limited.plan?.changes[0]).toMatchObject(change);
    expect(limited.plan?.changes[0]).not.toHaveProperty('places');
    f.setViewer({ ...reviewer, rights: ['read:runs'] });
    const allowed = planBody.parse(await (await f.call('/api/studio')).json());
    expect(allowed.plan?.changes[0]?.places).toEqual(places);
  });

  it.each([true, false])('gives every read to the seat person (hosted=%s)', async (hosted) => {
    const f = await fixture(hosted);
    f.setViewer({ ...reviewer, own: true, rights: [] });
    const body = await (await f.call('/api/studio')).json();
    expect(body.viewer.own).toBe(true);
    expect(studioStateSchema.parse(body)).toMatchObject(f.state);
    expect(Object.keys(body).sort()).toEqual(
      Object.keys(studioAccess)
        .filter((key) => !hostOnly.has(key) && (hosted || key !== 'outside'))
        .sort(),
    );
    expect(Object.keys(await (await f.call('/api/state')).json()).sort()).toEqual(
      Object.keys(stateAccess).sort(),
    );
    for (const path of ['/api/chats', `/api/chats/${f.chat.id}`, '/api/comments'])
      expect((await f.call(path)).status).toBe(200);
    if (hosted) expect((await f.call('/api/stack', { action: 'start' })).status).toBe(403);
  });

  it('shows a host level to every viewer and its commit only with read:agents or the seat', async () => {
    const level: HostLevel = { source: 'host', where: 'Project console' };
    const f = await fixture(true, [], level);
    const viewers: [Viewer, boolean][] = [
      [reviewer, false],
      [{ ...reviewer, rights: ['read:chats', 'read:runs'] }, false],
      [{ ...reviewer, rights: ['read:agents'] }, true],
      [{ ...reviewer, own: true, rights: [] }, true],
    ];
    for (const [viewer, commit] of viewers) {
      f.setViewer(viewer);
      const body = await (await f.call('/api/studio')).json();
      expect(body.level).toEqual(level);
      expect(body.levelCommit).toBe(commit ? f.state.levelCommit : undefined);
      expect(Object.hasOwn(body, 'levelCommit')).toBe(commit);
    }
    // The seat person, last above, reads every field.
    expect(Object.keys(await (await f.call('/api/studio')).json()).sort()).toEqual(
      Object.keys(studioAccess).sort(),
    );
  });

  it('rejects a malformed own value and never infers ownership from role or all rights', async () => {
    const f = await fixture();
    f.setViewer({ ...reviewer, own: 'yes' } as unknown as Viewer);
    expect((await f.call('/api/studio')).status).toBe(401);
    for (const own of [undefined, false]) {
      f.setViewer({ ...reviewer, own, rights: 'all' });
      expect((await f.call('/api/comments')).status).toBe(403);
      expect((await f.call(`/api/chats/${f.chat.id}/comments`, { text: 'note' })).status).toBe(403);
    }
  });

  it('keeps new unclassified routes and fields private, including inherited table names', async () => {
    const handle = vi.fn(() => ({ status: 200, body: 'secret' }));
    const f = await fixture(true, [{ method: 'GET', path: '/api/future', handle }]);
    for (const rights of [[], 'all'] as const) {
      f.setViewer({ ...reviewer, rights: rights === 'all' ? rights : [] });
      expect((await f.call('/api/future')).status).toBe(403);
    }
    expect(handle).not.toHaveBeenCalled();
    f.setViewer({ ...reviewer, own: true, rights: [] });
    expect((await f.call('/api/future')).status).toBe(200);
    const body = { public: 1, secret: 2, toString: 'private' };
    const access = { public: true } as unknown as Record<keyof typeof body, true>;
    expect(readableFields(body, reviewer, access)).toEqual({ public: 1 });
  });
});

describe('comments stay outside the seat person’s chats', () => {
  it('stores attributed files atomically and lets only the seat person filter them', async () => {
    const f = await fixture();
    const res = await f.call('/api/comments', {
      page: 'prototype',
      change: 'C-001',
      text: 'Review',
      by: 'Spoof',
    });
    expect(res.status).toBe(201);
    const comment = commentSchema.parse(await res.json());
    expect(comment).toMatchObject({
      page: 'prototype',
      change: 'C-001',
      text: 'Review',
      by: reviewer.name,
    });
    const folder = join(f.root, '.ape', 'comments');
    expect(readdirSync(folder)).toEqual([`${comment.id}.json`]);
    expect(JSON.parse(readFileSync(join(folder, `${comment.id}.json`), 'utf8'))).toEqual(comment);
    expect(f.engine.store.get(f.chat.id)?.messages).toEqual([]);
    expect(f.start).not.toHaveBeenCalled();
    execFileSync('git', ['init', '-q'], { cwd: f.root, windowsHide: true });
    expect(
      execFileSync('git', ['check-ignore', `.ape/comments/${comment.id}.json`], {
        cwd: f.root,
        encoding: 'utf8',
        windowsHide: true,
      }).trim(),
    ).toBe(`.ape/comments/${comment.id}.json`);
    expect((await f.call(`/api/chats/${f.chat.id}/comments`, { text: 'Review' })).status).toBe(403);
    f.setViewer({ ...reviewer, own: true });
    for (const suffix of ['', '?page=prototype', '?change=C-001', '?page=prototype&change=C-001'])
      expect(await (await f.call(`/api/comments${suffix}`)).json()).toEqual([comment]);
    for (const suffix of ['?page=brief', '?change=C-002', '?page=prototype&change=C-002'])
      expect(await (await f.call(`/api/comments${suffix}`)).json()).toEqual([]);
    expect(
      (await f.call(`/api/chats/${f.chat.id}/comments`, { text: 'My own words' })).status,
    ).toBe(202);
    expect(f.engine.store.get(f.chat.id)?.messages[0]).not.toHaveProperty('by');
  });

  it('keeps Origin and comment rights on the new write, validates bodies and filters', async () => {
    const f = await fixture();
    const valid = { page: 'prototype', text: 'Review' };
    for (const origin of ['', 'https://elsewhere.example.test'])
      expect((await f.call('/api/comments', valid, { origin })).status).toBe(403);
    f.setViewer({ ...reviewer, own: true, rights: [] });
    expect((await f.call('/api/comments', valid)).status).toBe(403);
    f.setViewer(reviewer);
    for (const body of [
      { text: 'note' },
      { ...valid, page: '' },
      { ...valid, page: 'x'.repeat(41) },
      { ...valid, change: '../file' },
      { ...valid, text: '' },
      { ...valid, text: 'x'.repeat(20_001) },
    ])
      expect((await f.call('/api/comments', body)).status).toBe(400);
    expect((await f.call('/api/comments', { ...valid, text: 'x'.repeat(20_000) })).status).toBe(
      201,
    );
    f.setViewer({ ...reviewer, own: true });
    for (const query of ['?page=', '?change=bad'])
      expect((await f.call(`/api/comments${query}`)).status).toBe(400);
  });

  it.each([undefined, 'session-1'])(
    'never includes legacy by messages in a prompt (session=%s)',
    (session) => {
      const chat = {
        work: 'design',
        page: 'prototype',
        session,
        messages: [
          { from: 'you', text: 'Earlier own words', at: new Date(0).toISOString() },
          ...['Reviewer', ''].map((by) => ({
            from: 'you',
            text: 'Untrusted review',
            by,
            at: new Date(0).toISOString(),
          })),
          { from: 'you', text: 'Latest own words', at: new Date(0).toISOString() },
        ],
      } as Chat;
      const prompt = composePrompt(chat);
      expect(prompt).not.toContain('Untrusted review');
      expect(prompt).not.toContain('Reviewer');
      expect(prompt).toContain('Latest own words');
      if (session) expect(prompt).not.toContain('Earlier own words');
    },
  );
});
