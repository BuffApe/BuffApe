import type { Server } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { agentLevels, committedLevel, readAgentsFile } from './commands/agents-file.ts';
import {
  createUiServer,
  listenLocal,
  Runner,
  Stack,
  studioRoutes,
  studioState,
  type Viewer,
} from './commands/ui/server.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((done) => server.close(() => done()))),
  );
  clearProducts();
  vi.unstubAllEnvs();
});

async function fixture(host: boolean | string = true, rights: Viewer['rights'] = 'all') {
  const root = product('review');
  const options = {
    product: 'Fixture',
    token: 'local-test',
    signIn: async () => ({
      viewer: { name: 'Person', email: 'person@example.test', role: 'owner' as const, rights },
    }),
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    ...(host !== false
      ? {
          level: {
            source: 'host' as const,
            where: typeof host === 'string' ? host : 'Project console',
          },
        }
      : {}),
  };
  const server = createUiServer({
    ...options,
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = (path: string, body?: unknown) =>
    fetch(
      `${url}/api/${path}`,
      body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { origin: url, 'content-type': 'application/json' },
            body: JSON.stringify(body),
          },
    );
  return { root, call };
}

it.each(['en', 'es'])(
  '%s: refuses every host-controlled level write before reading a body or touching Git',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const { root, call } = await fixture();
    const head = git(root, 'rev-parse', 'HEAD');
    for (const level of ['auto', 'guide', 'review', 'lead', 'invalid', null]) {
      const response = await call('level', { level, source: 'local' });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        ok: false,
        code: 'level_elsewhere',
        error:
          locale === 'en'
            ? 'Change the development level in Project console.'
            : 'Cambia el nivel de desarrollo en Project console.',
      });
    }
    expect(committedLevel(root)).toBe('review');
    expect((await readAgentsFile(root))?.level).toBe('review');
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(root, 'status', '--porcelain')).toBe('');
  },
);

it('reports the committed level and its commit beside the host place, without blocking agent choices', async () => {
  const { root, call } = await fixture();
  const head = git(root, 'rev-parse', 'HEAD');
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: lead\n---\n');
  const state = await (await call('studio')).json();
  expect(state.level).toEqual({ source: 'host', where: 'Project console' });
  expect(state.committedLevel).toBe('review');
  expect(state.effectiveLevel).toBe('lead');
  expect(state.levelCommit).toBe(head);
  expect((await call('agents', { role: 'loop', agent: 'codex' })).status).toBe(202);
  expect((await call('agents', { role: 'coding', agent: 'claude' })).status).toBe(202);
  expect(await readAgentsFile(root)).toEqual({
    default: 'codex',
    work: { coding: 'claude' },
    level: 'lead',
  });
  expect(committedLevel(root)).toBe('review');
}, 120_000);

it('keeps the existing level save and state shape when the option is absent', async () => {
  const { root, call } = await fixture(false);
  const state = await (await call('studio')).json();
  expect(state).not.toHaveProperty('level');
  expect(state).not.toHaveProperty('levelCommit');
  expect(
    (await call('level', { level: 'auto', source: 'host', where: 'untrusted body' })).status,
  ).toBe(202);
  expect(committedLevel(root)).toBe('auto');
});

it.each([true, false])(
  'host control %s: rejects a level in an assignment and saves the agent choice alone',
  async (host) => {
    const { root, call } = await fixture(host, ['settings', 'build']);
    expect((await call('agents', { role: 'loop', agent: 'codex', level: 'auto' })).status).toBe(
      400,
    );
    expect(await readAgentsFile(root)).toEqual({ default: 'claude', work: {}, level: 'review' });
    expect((await call('agents', { role: 'loop', agent: 'codex' })).status).toBe(202);
    expect(await readAgentsFile(root)).toEqual({ default: 'codex', work: {}, level: 'review' });
    const body = { step: 'brand', files: ['plan/agents.md'] };
    const preview = await (await call('save', body)).json();
    expect(preview.preview).toEqual(body.files);
    expect(preview.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const saved = await (await call('save', { ...body, fingerprint: preview.fingerprint })).json();
    expect(saved.ok).toBe(true);
    expect(saved.files).toEqual(body.files);
    expect(committedLevel(root)).toBe('review');
    expect(git(root, 'show', 'HEAD:plan/agents.md')).toContain('default: codex');
    expect(git(root, 'status', '--porcelain')).toBe('');
  },
  120_000,
);

it.each(['en', 'es'])(
  '%s: refuses direct level edits through generic save, including downgrades',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const { root, call } = await fixture();
    const head = git(root, 'rev-parse', 'HEAD');
    for (const level of ['auto', 'lead']) {
      put(root, 'plan/agents.md', `---\ndefault: codex\nwork: {}\nlevel: ${level}\n---\n`);
      const status = git(root, 'status', '--porcelain');
      for (const fingerprint of [undefined, 'a'.repeat(64)]) {
        const result = await (
          await call('save', {
            step: 'brand',
            files: ['plan/agents.md'],
            fingerprint,
          })
        ).json();
        expect(result).toMatchObject({
          ok: false,
          code: 'level_elsewhere',
          detail:
            locale === 'en'
              ? 'Change the development level in Project console.'
              : 'Cambia el nivel de desarrollo en Project console.',
        });
        expect(committedLevel(root)).toBe('review');
        expect((await readAgentsFile(root))?.level).toBe(level);
        expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
        expect(git(root, 'status', '--porcelain')).toBe(status);
      }
    }
  },
);

it('refuses a level edited after an agents-only save preview', async () => {
  const { root, call } = await fixture();
  expect((await call('agents', { role: 'loop', agent: 'codex' })).status).toBe(202);
  const body = { step: 'prototype', files: ['plan/agents.md'] };
  const preview = await (await call('save', body)).json();
  expect(preview.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  put(root, 'plan/agents.md', '---\ndefault: codex\nwork: {}\nlevel: auto\n---\n');
  const result = await (await call('save', { ...body, fingerprint: preview.fingerprint })).json();
  expect(result).toMatchObject({ ok: false, code: 'level_elsewhere' });
  expect(committedLevel(root)).toBe('review');
}, 120_000);

it.each(['damaged', 'unreadable'])(
  'refuses a %s proposed level instead of assuming guide',
  async (kind) => {
    const { root, call } = await fixture();
    put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
    const head = commit(root);
    const text =
      kind === 'damaged'
        ? 'damaged'
        : `---\ndefault: claude\nwork: {}\nlevel: auto\n---\n${'x'.repeat(5 * 1024 * 1024)}`;
    put(root, 'plan/agents.md', text);
    const result = await (await call('save', { step: 'brand', files: ['plan/agents.md'] })).json();
    expect(result).toMatchObject({ ok: false, code: 'level_elsewhere' });
    expect(committedLevel(root)).toBe('guide');
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  },
);

// Over the committed readers' 1 MiB, under the save Git's 4 MiB: committed reads it as guide.
const large = (level: string) =>
  `---\ndefault: claude\nwork: {}\nlevel: ${level}\n---\n${'x'.repeat(2 * 1024 * 1024)}`;
it.each([
  ['grows past', 'lead', '---\ndefault: claude\nwork: {}\nlevel: lead\n---\n', large('lead')],
  ['shrinks under', 'guide', large('auto'), '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n'],
])(
  'refuses a save whose plan/agents.md %s the committed size limit',
  async (_, level, onMain, saved) => {
    const { root, call } = await fixture();
    put(root, 'plan/agents.md', onMain);
    const head = commit(root);
    expect(committedLevel(root)).toBe(level);
    expect((await agentLevels(root)).committed).toBe(level);
    put(root, 'plan/agents.md', saved);
    const body = { step: 'brand', files: ['plan/agents.md'] };
    const preview = await (await call('save', body)).json();
    const result = await (await call('save', { ...body, fingerprint: preview.fingerprint })).json();
    expect(result).toMatchObject({ ok: false, code: 'level_elsewhere' });
    expect(committedLevel(root)).toBe(level);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  },
);

it.each(['', ' \t '])('treats a blank host place %j as no level option', async (where) => {
  const { root, call } = await fixture(where);
  const state = await (await call('studio')).json();
  expect(state).not.toHaveProperty('level');
  expect(state).not.toHaveProperty('levelCommit');
  expect((await call('level', { level: 'auto' })).status).toBe(202);
  expect(committedLevel(root)).toBe('auto');
});

it('keeps host control visible without exposing level facts to a viewer without read:agents', async () => {
  const { call } = await fixture(true, ['settings']);
  const state = await (await call('studio')).json();
  expect(state.level).toEqual({ source: 'host', where: 'Project console' });
  for (const field of ['agents', 'committedLevel', 'effectiveLevel', 'levelCommit'])
    expect(state).not.toHaveProperty(field);
  expect((await (await call('level', { level: 'auto' })).json()).code).toBe('level_elsewhere');
});

it('binds the host display to main, follows a new commit and never calls a damaged commit saved', async () => {
  const root = product('review');
  const head = git(root, 'rev-parse', 'main');
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n');
  expect(await agentLevels(root, true)).toEqual({
    committed: 'review',
    effective: 'review',
    neverAsk: false,
    commit: head,
  });
  const next = commit(root);
  expect(await agentLevels(root, true)).toEqual({
    committed: 'auto',
    effective: 'auto',
    neverAsk: false,
    commit: next,
  });
  put(root, 'plan/agents.md', 'damaged');
  commit(root);
  expect(await agentLevels(root, true)).toEqual({
    committed: 'guide',
    effective: 'guide',
    neverAsk: false,
  });
});
