import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import { studioStateSchema } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { recordVersion } from './commands/prototype/versions.ts';
import { commandFor, resultOf } from './commands/ui/commands.ts';
import { Runner, type Start } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

const folders: string[] = [];
const servers: Server[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const put = (root: string, path: string, content: string) => {
  const file = join(root, path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
};
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
};
async function fixture(start?: Start) {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-br28c-'));
  folders.push(root);
  git(root, 'init', '-b', 'main', '-q');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'user.name', 'Person');
  git(root, 'config', 'core.autocrlf', 'false');
  put(root, 'buffcore.config.ts', 'export default {};');
  put(
    root,
    'plan/changes/C-012-notes.md',
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  const source = commit(root);
  put(
    root,
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: '2026-11-03T12:00:00.000Z',
      dirty: false,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit(root);
  await recordVersion(root, 'C-012', 'First draft');
  commit(root);
  const options = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: start
      ? new Runner(root, start)
      : ({
          cwd: root,
          all: () => ({}),
          run: vi.fn((_id, _spec, onEnd?: () => void) => {
            onEnd?.();
            return true;
          }),
        } as unknown as Runner),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    token: 'person',
    script: async () => '',
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (body?: unknown, token = 'person', path = '/api/approve') =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-ape-token': token },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    root,
    call,
    source,
    run: options.runner.run,
    runner: options.runner,
    file: join(root, 'prototype/versions/C-012.json'),
  };
}
const approve = { kind: 'prototype', change: 'C-012', version: 1 };
const deploy = {
  id: 'deploy',
  server: { destination: 'owner@192.0.2.10', addressKind: 'network', address: '192.0.2.10' },
};

describe('a person signs the commit before a studio release', () => {
  it('also refuses unsigned deploy aliases without starting anything', async () => {
    const f = await fixture();
    expect((await f.call({ ...deploy, id: 'deploy:anything' }, 'person', '/api/run')).status).toBe(
      409,
    );
    expect(f.run).not.toHaveBeenCalled();
    expect(existsSync(join(f.root, '.git/ape-merge.lock'))).toBe(false);
  });

  it('names an unset Git email and a malformed record separately', async () => {
    const f = await fixture();
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(f.root, 'no-global-config'));
    vi.stubEnv('GIT_CONFIG_SYSTEM', join(f.root, 'no-system-config'));
    git(f.root, 'config', '--unset', 'user.email');
    expect(() => git(f.root, 'config', '--get', 'user.email')).toThrow();
    const missing = await f.call({ kind: 'release' });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      error: 'Set git user.email before approving the release.',
    });
    git(f.root, 'config', 'user.email', 'person@example.test');
    put(f.root, '.git/ape-release-approval.json', '{broken');
    const malformed = await f.call({ kind: 'release' });
    expect(malformed.status).toBe(409);
    expect(await malformed.json()).toEqual({
      error: 'The release approval record is malformed; restore a valid record before signing.',
    });
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    expect(f.run).not.toHaveBeenCalled();
  });
  it('runs nothing without a signature, deploys the signed commit, and refuses the next commit', async () => {
    const f = await fixture();
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    expect(f.run).not.toHaveBeenCalled();
    const signed = await f.call({ kind: 'release' });
    expect(signed.status).toBe(201);
    expect(await signed.json()).toMatchObject({
      kind: 'release',
      signatures: [{ by: 'person@example.test', commit: git(f.root, 'rev-parse', 'HEAD') }],
    });
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(202);
    expect(f.run).toHaveBeenCalledTimes(1);
    put(f.root, 'new.txt', 'new commit');
    commit(f.root);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    expect(f.run).toHaveBeenCalledTimes(1);
    expect((await f.call({ kind: 'release' })).status).toBe(201);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(202);
    expect(f.run).toHaveBeenCalledTimes(2);
  });

  it('enforces named release signers from main, ignoring signer and role supplied in a body', async () => {
    const f = await fixture();
    put(f.root, 'plan/approvals.md', '---\nrelease: {kind: one, of: [owner@example.test]}\n---\n');
    commit(f.root);
    const refused = await f.call({ kind: 'release' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: 'This person is not named by the approval rule.',
    });
    expect(
      (await f.call({ kind: 'release', signer: 'owner@example.test', role: 'owner' })).status,
    ).toBe(400);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    expect(f.run).not.toHaveBeenCalled();
    git(f.root, 'config', 'user.email', 'owner@example.test');
    expect((await f.call({ kind: 'release' })).status).toBe(201);
    git(f.root, 'config', 'user.email', 'person@example.test');
    expect((await f.call({ kind: 'release' })).status).toBe(409);
  });

  it('waits for a shared release rule and never pools signatures across commits', async () => {
    const f = await fixture();
    put(
      f.root,
      'plan/approvals.md',
      '---\nrelease: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
    );
    commit(f.root);
    expect((await f.call({ kind: 'release' })).status).toBe(409);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    put(f.root, 'new.txt', 'new commit');
    commit(f.root);
    git(f.root, 'config', 'user.email', 'other@example.test');
    expect((await f.call({ kind: 'release' })).status).toBe(409);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    expect(f.run).not.toHaveBeenCalled();
    git(f.root, 'config', 'user.email', 'person@example.test');
    expect((await f.call({ kind: 'release' })).status).toBe(201);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(202);
  });
});

function releaseLane(root: string): string {
  put(root, '.git/info/exclude', 'lane/\n');
  const path = join(root, 'lane');
  git(root, 'worktree', 'add', '-qb', 'change/C-012-notes', path);
  put(path, 'feature.txt', 'change\n');
  commit(path);
  return path;
}

function deployChild(): ChildProcess {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
}

describe('the studio release holds the merge lock until the run ends', { timeout: 30_000 }, () => {
  it.each([0, 1, null])(
    'keeps the deployed commit signed and releases the lock after close %s',
    async (code) => {
      const child = deployChild();
      let deployRead = () => '';
      const f = await fixture((spec, cwd) => {
        expect(spec.args[0]).toBe('deploy');
        deployRead = () => git(cwd, 'rev-parse', 'HEAD');
        return child;
      });
      releaseLane(f.root);
      const signed = git(f.root, 'rev-parse', 'HEAD');
      expect((await f.call({ kind: 'release' })).status).toBe(201);
      expect((await f.call(deploy, 'person', '/api/run')).status).toBe(202);
      const merge = await f.call({ change: 'C-012' }, 'person', '/api/merge');
      expect(merge.status).toBe(409);
      expect(await merge.json()).toMatchObject({ reason: 'busy' });
      const catchUp = await f.call(
        { change: 'C-012', action: 'catch-up' },
        'person',
        '/api/worktree',
      );
      expect(catchUp.status).toBe(409);
      expect(await catchUp.json()).toMatchObject({ reason: 'busy' });
      // prepareDeploy reads HEAD later, after the concurrent merge attempt has returned.
      const deployed = deployRead();
      expect(deployed).toBe(signed);
      child.emit('close', code, code === null ? 'SIGTERM' : null);
      expect(existsSync(join(f.root, '.git/ape-merge.lock'))).toBe(false);
      expect(
        (await f.call({ change: 'C-012', action: 'catch-up' }, 'person', '/api/worktree')).status,
      ).toBe(200);
    },
  );

  it('refuses while an older merge is checking, then refuses the approval made stale by that merge', async () => {
    const start = vi.fn<Start>(() => deployChild());
    const f = await fixture(start);
    releaseLane(f.root);
    expect((await f.call({ kind: 'release' })).status).toBe(201);
    let resume = () => {};
    let entered = () => {};
    const checking = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const wait = new Promise<boolean>((resolve) => {
      resume = () => resolve(true);
    });
    const pending = mergeOne(f.root, 'C-012', {
      ...defaultMergeTools,
      check: async () => {
        entered();
        return wait;
      },
    });
    try {
      await checking;
      expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
      expect(start).not.toHaveBeenCalled();
    } finally {
      resume();
    }
    expect(await pending).toMatchObject({ ok: true });
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(409);
    expect(start).not.toHaveBeenCalled();
  });

  it('releases the lock if starting throws, and keeps it through an error until the child closes', async () => {
    const child = deployChild();
    const start = vi
      .fn<Start>()
      .mockImplementationOnce(() => {
        throw new Error('start failed');
      })
      .mockReturnValue(child);
    const f = await fixture(start);
    expect((await f.call({ kind: 'release' })).status).toBe(201);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(400);
    expect(existsSync(join(f.root, '.git/ape-merge.lock'))).toBe(false);
    expect((await f.call(deploy, 'person', '/api/run')).status).toBe(202);
    child.emit('error', new Error('spawn failed'));
    expect(existsSync(join(f.root, '.git/ape-merge.lock'))).toBe(true);
    child.emit('close', -1);
    expect(existsSync(join(f.root, '.git/ape-merge.lock'))).toBe(false);
  });
});

afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const root of folders.splice(0)) {
    if (!resolve(root).startsWith(resolve(join(tmpdir(), 'buffcore-br28c-'))))
      throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true });
  }
  vi.unstubAllEnvs();
});

describe('the studio prototype approval', () => {
  it('uses main policy and hides partial approval from studio polls until the second signature', async () => {
    const { root, call, file } = await fixture();
    put(
      root,
      'plan/approvals.md',
      '---\nprototype: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
    );
    commit(root);
    git(root, 'checkout', '-qb', 'change/C-012-weakened');
    put(root, 'plan/approvals.md', '---\nprototype: null\n---\n');
    commit(root);
    expect((await call(approve)).status).toBe(409);
    git(root, 'checkout', 'main');
    put(root, 'plan/approvals.md', '---\nprototype: null\n---\n');
    expect((await call(approve)).status).toBe(201);
    const partial = prototypeVersionsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(partial.approved?.approval.rule?.kind).toBe('two');
    expect(partial.approved?.approval.signatures).toHaveLength(1);
    const first = studioStateSchema.parse(
      await (await call(undefined, 'person', '/api/studio')).json(),
    );
    expect(first.versions?.[0]?.versions).toEqual(partial.versions);
    expect(first.versions?.[0]?.approved).toBeUndefined();
    git(root, 'config', 'user.email', 'other@example.test');
    expect((await call(approve)).status).toBe(201);
    const last = studioStateSchema.parse(
      await (await call(undefined, 'person', '/api/studio')).json(),
    );
    expect(last.versions?.[0]?.approved?.approval.signatures).toHaveLength(2);
  });

  it('records the person, date, source commit and fingerprints in BR27 format and polls it', async () => {
    const { call, root, source, file } = await fixture();
    const response = await call(approve);
    expect(response.status).toBe(201);
    const record = prototypeVersionsSchema.parse(await response.json());
    expect(record.approved?.version).toBe(1);
    expect(record.approved?.approval).toMatchObject({
      kind: 'prototype',
      signatures: [
        { by: 'person@example.test', commit: source, at: expect.stringMatching(/^\d{4}-/) },
      ],
    });
    const version = record.versions[0];
    expect(record.approved?.approval.signatures[0]?.fingerprint).toBe(
      `${version?.report}:${version?.data}:${version?.design}`,
    );
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(record);
    const state = studioStateSchema.parse(
      await (await call(undefined, 'person', '/api/studio')).json(),
    );
    expect(state.versions).toEqual([record]);
    expect(git(root, 'status', '--porcelain')).not.toContain('C-012.json');
    expect(JSON.parse(git(root, 'show', 'main:prototype/versions/C-012.json'))).toEqual(record);
  });

  it('refuses a second approval with 409 naming the approved version, without changing a byte', async () => {
    const { call, file } = await fixture();
    expect((await call(approve)).status).toBe(201);
    const before = readFileSync(file, 'utf8');
    const response = await call({ ...approve, version: 99 });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/C-012.*(?:version|v) ?1/i);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('answers 404 for a version the change has not recorded, without writing', async () => {
    const { call, file } = await fixture();
    const before = readFileSync(file, 'utf8');
    const response = await call({ ...approve, version: 7 });
    expect(response.status).toBe(404);
    expect((await response.json()).error).toMatch(/C-012.*7/);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('refuses another run token and malformed or traversing requests without writing', async () => {
    const { call, file } = await fixture();
    const before = readFileSync(file, 'utf8');
    expect((await call(approve, 'other')).status).toBe(403);
    for (const body of [
      { ...approve, change: '../C-012' },
      { ...approve, version: 0 },
      { ...approve, version: '1' },
      { ...approve, by: 'agent' },
    ])
      expect((await call(body)).status).toBe(400);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('requires the git identity, and never accepts an identity in the request', async () => {
    const { call, root, file } = await fixture();
    git(root, 'config', 'user.email', '');
    const before = readFileSync(file, 'utf8');
    expect((await call(approve)).status).toBe(400);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('refuses an uncommitted snapshot edit without rewriting the version', async () => {
    const { call, root, file } = await fixture();
    const before = readFileSync(file, 'utf8');
    put(
      root,
      `prototype/snapshots/${git(root, 'ls-tree', '--name-only', 'HEAD:prototype/snapshots/').split('\n')[0]}/data.json`,
      '{"records":[],"relationships":[],"changed":true}',
    );
    const response = await call(approve);
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/fingerprint changed|huella/);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it.each(['report.json', 'data.json'])(
    'names a stale fingerprint when %s changed since the version',
    async (name) => {
      vi.stubEnv('LANG', 'en');
      vi.stubEnv('LC_ALL', 'en');
      const { call, root, file } = await fixture();
      const before = readFileSync(file, 'utf8');
      put(
        root,
        `prototype/snapshots/${git(root, 'ls-tree', '--name-only', 'HEAD:prototype/snapshots/').split('\n')[0]}/${name}`,
        name === 'data.json'
          ? '{"records":[],"relationships":[],"changed":true}'
          : JSON.stringify({
              commit: git(root, 'rev-parse', 'HEAD'),
              createdAt: '2026-11-03T13:00:00.000Z',
              dirty: false,
              design: 'design-two',
              scenes: [],
            }),
      );
      commit(root);
      const response = await call(approve);
      expect(response.status).toBe(409);
      expect((await response.json()).error).toMatch(/snapshot fingerprint changed/i);
      expect(readFileSync(file, 'utf8')).toBe(before);
    },
  );
});

describe('version and comparison command ids', () => {
  const context = { seeds: [], changes: ['C-012'] };
  it('uses only the fixed CLI words and validated change and version parts', () => {
    vi.stubEnv('LANG', 'en');
    vi.stubEnv('LC_ALL', 'en');
    expect(commandFor('version:C-012', context)).toEqual({
      program: 'ape',
      args: ['prototype', 'version', 'C-012', '--why', expect.any(String), '--json'],
      json: true,
    });
    expect(commandFor('compare:C-012:2:12', context)).toEqual({
      program: 'ape',
      args: ['prototype', 'compare', 'C-012', '2', '12', '--json'],
      json: true,
    });
  });
  it.each([
    'version:C-013',
    'version:../C-012',
    'version:C-012:1',
    'version:C-012\n',
    'compare:C-012:1:2:3',
    'compare:C-012:0:2',
    'compare:C-012:01:2',
    'compare:C-012:-1:2',
    'compare:C-012:1;echo:2',
    'compare:C-012:1:--json',
    'compare:C-012:1e2:2',
    'compare:C-012:1:9007199254740992',
    'compare:C-013:1:2',
    'compare:C-012:1',
    'compare:C-012:1:2\n',
    'compare:C-012:1:2\r',
  ])('refuses %s', (id) => {
    expect(commandFor(id, context)).toBeNull();
  });
  it('preserves BR27 comparison JSON in the polled run, including screen and design differences', () => {
    const result = {
      ok: true,
      scenes: { added: ['home'], removed: [] },
      changes: [{ change: 'added', record: 'notes' }],
      design: { changed: true },
    };
    expect(resultOf('compare:C-012:1:2', 0, JSON.stringify(result))).toMatchObject({
      state: 'passed',
      output: JSON.stringify(result),
    });
  });
});
