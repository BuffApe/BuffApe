import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { studioStateSchema } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { hostGitSync } from './commands/safe-git.ts';
import { TurnMigrations } from './commands/ui/chat/migration-turn.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const roots: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function fixture(hosted = false, scenario?: 'waiver' | 'shallow') {
  let root = mkdtempSync(join(tmpdir(), 'buffcore-mark-built-'));
  roots.push(root);
  const git = (...args: string[]) => hostGitSync(root, args).trim();
  const put = (file: string, content: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  const commit = (message: string) => {
    git('add', '.');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-qb', 'main');
  git('config', 'user.name', 'Test Person');
  git('config', 'user.email', 'person@example.test');
  if (scenario === 'shallow')
    git('commit', '--allow-empty', '-qm', 'earlier build\n\nChange: C-012');
  const waiver = scenario === 'waiver' ? 'noScreens: true\n' : '';
  put(
    'plan/changes/C-012-notes.md',
    `---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\n${waiver}doneWhen: [pnpm test]\n---\nNotes.\n`,
  );
  put('screens.ts', 'export const name = "Notes";\n');
  const source = commit('build the prototype');
  const at = '2026-11-03T12:00:00Z';
  const version = {
    version: 1,
    commit: source,
    at,
    report: 'r',
    data: 'd',
    design: 's',
    why: 'Notes',
  };
  const record = {
    change: 'C-012',
    versions: [version],
    approved: {
      version: 1,
      approval: {
        kind: 'prototype',
        signatures: [{ by: 'person@example.test', at, commit: source, fingerprint: 'r:d:s' }],
      },
    },
  };
  const recordFile = 'prototype/versions/C-012.json';
  put(recordFile, JSON.stringify(record));
  const before = commit('approve the prototype');
  if (scenario === 'shallow') {
    const clone = join(root, 'shallow');
    // Test setup with plain git: the studio's git allows no transport (GIT_ALLOW_PROTOCOL=none).
    execFileSync('git', ['clone', '--quiet', '--depth=2', pathToFileURL(root).href, clone]);
    root = clone;
    git('config', 'user.name', 'Test Person');
    git('config', 'user.email', 'person@example.test');
  }
  const options = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { cwd: root, all: () => ({}) } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const turnMigrations = new TurnMigrations(root, {
    APE_ENV: 'test',
    DATABASE_URL: 'postgres://localhost/test',
  });
  const save = vi.fn(async () => ({ status: 'saved' as const, receipt: 'fixture' }));
  const server = createUiServer({
    ...options,
    token: 'person',
    script: async () => '',
    turnMigrations,
    ...(hosted
      ? {
          save,
          signIn: async (req) => ({
            viewer: {
              name: 'Test Person',
              email: 'person@example.test',
              role: 'owner',
              rights: 'all' as const,
              own: req.headers['x-test-caller'] !== 'agent',
            },
          }),
        }
      : {}),
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const origin = `http://127.0.0.1:${port}`;
  const body = { step: 'mark-built', change: record.change, version: 1, commit: source };
  const call = (headers?: Record<string, string>, input = body) =>
    fetch(`${origin}/api/save`, {
      method: 'POST',
      headers: { origin, 'x-ape-token': 'person', ...headers },
      body: JSON.stringify(input),
    });
  const facts = async () =>
    studioStateSchema.parse(
      await (await fetch(`${origin}/api/studio`, { headers: { 'x-ape-token': 'person' } })).json(),
    );
  return {
    root,
    git,
    put,
    record,
    recordFile,
    before,
    source,
    body,
    call,
    facts,
    save,
    turnMigrations,
  };
}

it('records the existing Change trailer exactly once, preserving the tree and staged files', async () => {
  const f = await fixture();
  const first = await f.facts();
  expect(first.plan?.changes[0]).toMatchObject({ state: 'planned', latestPrototypeOnMain: true });
  f.put('unrelated.ts', 'export const unrelated = true;\n');
  f.git('add', 'unrelated.ts');
  const status = f.git('status', '--porcelain');
  const tree = f.git('rev-parse', 'HEAD^{tree}');
  const replies = await Promise.all([f.call(), f.call()]).then((responses) =>
    Promise.all(responses.map((response) => response.json())),
  );
  expect(replies.map(({ ok }) => ok).sort()).toEqual([false, true]);
  const head = f.git('rev-parse', 'HEAD');
  expect(head).not.toBe(f.before);
  expect(f.git('rev-parse', 'HEAD~1')).toBe(f.before);
  expect(f.git('rev-parse', 'HEAD^{tree}')).toBe(tree);
  expect(f.git('status', '--porcelain')).toBe(status);
  expect(f.git('log', '-1', '--format=%(trailers:key=Change,valueonly)')).toBe('C-012');
  expect((await f.facts()).plan?.changes[0]?.state).toBe('merged');
  expect(await (await f.call()).json()).toMatchObject({ ok: false });
  expect(f.git('rev-parse', 'HEAD')).toBe(head);
});

it('refuses a turn token, a request without browser origin, and a hosted agent', async () => {
  const local = await fixture();
  const turn = local.turnMigrations.launch(local.body.change, local.root, () => true);
  expect(turn).toBeDefined();
  const turnToken = turn?.proof.split('.')[1] ?? '';
  expect(
    (await local.call({ 'x-ape-token': turnToken, authorization: `Bearer ${turnToken}` })).status,
  ).toBe(403);
  expect((await local.call({ origin: '' })).status).toBe(403);
  expect(local.git('rev-parse', 'HEAD')).toBe(local.before);

  const hosted = await fixture(true);
  expect((await hosted.call({ 'x-test-caller': 'agent' })).status).toBe(403);
  expect(hosted.save).not.toHaveBeenCalled();
  expect(hosted.git('rev-parse', 'HEAD')).toBe(hosted.before);
  expect(await (await hosted.call()).json()).toMatchObject({ ok: true });
  expect(hosted.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      step: 'build',
      files: [],
      base: hosted.before,
    }),
  );
});

it('refuses the stale approval when a newer version is waiting', async () => {
  const f = await fixture();
  const first = f.record.versions[0];
  f.put(f.recordFile, JSON.stringify({ ...f.record, versions: [first, { ...first, version: 2 }] }));
  expect(await (await f.call()).json()).toMatchObject({ ok: false });
  expect(f.git('rev-parse', 'HEAD')).toBe(f.before);
});

it('refuses Mark built when the approved version exists only on a branch', async () => {
  const f = await fixture();
  f.git('switch', '-qc', 'prototype-branch');
  f.git('commit', '--allow-empty', '-qm', 'branch-only prototype');
  const commit = f.git('rev-parse', 'HEAD');
  f.git('switch', '-q', 'main');
  const first = f.record.versions[0];
  const approval = f.record.approved.approval;
  f.put(
    f.recordFile,
    JSON.stringify({
      ...f.record,
      versions: [{ ...first, commit }],
      approved: {
        version: 1,
        approval: { ...approval, signatures: approval.signatures.map((s) => ({ ...s, commit })) },
      },
    }),
  );
  f.git('add', f.recordFile);
  f.git('commit', '-qm', 'record the branch preview');
  const main = f.git('rev-parse', 'HEAD');
  expect((await f.facts()).plan?.changes[0]).toMatchObject({
    state: 'planned',
    latestPrototypeOnMain: false,
  });
  expect(await (await f.call(undefined, { ...f.body, commit })).json()).toMatchObject({
    ok: false,
  });
  expect(f.git('rev-parse', 'HEAD')).toBe(main);
});

it('uses Work’s effective waiver for a noScreens header with a recorded prototype', async () => {
  const f = await fixture(false, 'waiver');
  const change = (await f.facts()).plan?.changes[0];
  expect(change).toMatchObject({ state: 'planned', latestPrototypeOnMain: true });
  expect(change).not.toHaveProperty('noScreens');
  expect(await (await f.call()).json()).toMatchObject({ ok: true });
  expect((await f.facts()).plan?.changes[0]?.state).toBe('merged');
});

it('refuses Mark built in a shallow clone even though the approved prototype is reachable', async () => {
  const f = await fixture(false, 'shallow');
  expect(f.git('rev-parse', '--is-shallow-repository')).toBe('true');
  expect(f.git('rev-parse', 'HEAD^')).toBe(f.source);
  expect(f.git('log', '--format=%(trailers:key=Change,valueonly)')).toBe('');
  vi.stubEnv('LC_ALL', 'en');
  try {
    expect(await (await f.call()).json()).toEqual({
      ok: false,
      detail: 'Load the full Git history before marking this change built.',
    });
    vi.stubEnv('LC_ALL', 'es');
    expect(await (await f.call()).json()).toEqual({
      ok: false,
      detail: 'Carga el historial completo de Git antes de marcar este cambio como construido.',
    });
  } finally {
    vi.unstubAllEnvs();
  }
  expect((await f.facts()).plan?.changes[0]).toMatchObject({
    state: 'planned',
    latestPrototypeOnMain: null,
  });
  expect(f.git('rev-parse', 'HEAD')).toBe(f.before);
});
