import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prototypeScenesReplySchema, studioStateSchema } from '@buffcore/contracts/workbench';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readAgentsFile, writeAgentsFile } from './commands/agents-file.ts';
import { brandFingerprint } from './commands/ui/brand-approval.ts';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import * as shutdownModule from './commands/ui/chat/shutdown.ts';
import { addUiCommand, ui } from './commands/ui/index.ts';
import { builtPage, pageScript } from './commands/ui/page.ts';
import * as runnerModule from './commands/ui/runner.ts';
import * as serverModule from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import * as project from './project.ts';
import { writeBrand } from './test/brand-fixture.ts';

const folders: string[] = [];
const servers: Server[] = [];
const temporary = () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-br28a-'));
  folders.push(root);
  return root;
};
afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const root of folders.splice(0)) {
    // Only test-created folders, each directly under the operating system's temp directory.
    if (!root.startsWith(join(tmpdir(), 'buffcore-br28a-')))
      throw new Error('unexpected test path');
    rmSync(root, { recursive: true, force: true });
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function fixture(branch = 'fixture-branch') {
  const root = temporary();
  execFileSync('git', ['init', '-b', branch, '--quiet'], { cwd: root });
  const stack = new Stack(
    root,
    { app: 'http://localhost:7702', admin: 'http://localhost:7701', api: 'http://localhost:7700' },
    undefined,
    async () => false,
  );
  const all = () => ({
    migrate: {
      state: 'passed' as const,
      durationMs: 5,
      summary: { key: 'workbench.summary.done' },
    },
  });
  const run = vi.fn(() => true);
  const options = {
    product: 'Fixture product',
    stack,
    runner: { all, run } as unknown as runnerModule.Runner,
    plan: () => ({ seeds: ['minimal'], changes: [], prototypeHome: false }),
  };
  const detect = vi.fn(async () => [
    { id: 'codex' as const, state: 'ready' as const, version: '1.2.3' },
  ]);
  const state = studioState(root, options, detect);
  const server = serverModule.createUiServer({
    ...options,
    token: 'test-token',
    script: async () => 'old-page',
    routes: studioRoutes(root, state),
  });
  servers.push(server);
  const port = await serverModule.listenLocal(server, 0);
  const call = (path: string, body?: unknown, token: string | null = 'test-token') =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: token ? { 'x-ape-token': token } : {},
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { root, options, call, state, detect, run };
}

describe('studio routes', () => {
  it('lists the actual prototype scenes without props, with an empty list before a prototype exists', async () => {
    const f = await fixture();
    expect((await f.call('/api/prototype/scenes', undefined, null)).status).toBe(403);
    expect(await (await f.call('/api/prototype/scenes')).json()).toEqual({
      ok: false,
      reason: 'none',
    });
    mkdirSync(join(f.root, 'prototype'), { recursive: true });
    writeFileSync(
      join(f.root, 'prototype/scenes.ts'),
      `export default {
      scenes: [
        { key: 'app', title: 'App', surface: 'app', props: { note: 'synthetic' } },
        { key: 'console / first', title: 'Console', surface: 'admin', props: { secret: 'not metadata' } },
      ], flows: [],
    };`,
    );
    const result = await f.call('/api/prototype/scenes');
    expect(result.status).toBe(200);
    expect(prototypeScenesReplySchema.parse(await result.json())).toEqual({
      ok: true,
      scenes: [
        { key: 'app', title: 'App', surface: 'app' },
        { key: 'console / first', title: 'Console', surface: 'admin' },
      ],
    });
  });

  it.each([false, true])(
    'after the deadline, only a timely majority is exposed (late second signature: %s)',
    async (late) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-05T12:00:00Z'));
      const f = await fixture();
      const signatures = ['a@example.test', 'b@example.test'].map((by, i) => ({
        by,
        at: late && i === 1 ? '2026-11-04T00:00:00Z' : '2026-11-03T12:00:00Z',
        commit: 'a'.repeat(40),
        fingerprint: 'r:d:s',
      }));
      const approval = {
        kind: 'prototype',
        signatures,
        rule: {
          kind: 'majority',
          of: ['a@example.test', 'b@example.test', 'c@example.test'],
          by: '2026-11-03',
        },
      };
      mkdirSync(join(f.root, 'prototype/versions'), { recursive: true });
      writeFileSync(
        join(f.root, 'prototype/versions/C-001.json'),
        JSON.stringify({
          change: 'C-001',
          versions: [
            {
              version: 1,
              commit: 'a'.repeat(40),
              report: 'r',
              data: 'd',
              design: 's',
              why: 'Fixture',
              at: '2026-11-03T12:00:00Z',
            },
          ],
          approved: { version: 1, approval },
        }),
      );
      writeBrand(f.root);
      const fingerprint = await brandFingerprint(f.root, 'neutral');
      writeFileSync(
        join(f.root, 'design/approval.json'),
        JSON.stringify({
          ...approval,
          kind: 'brand',
          signatures: signatures.map((signature) => ({ ...signature, fingerprint })),
        }),
      );
      const response = await f.call('/api/studio');
      expect(response.status).toBe(200);
      const state = studioStateSchema.parse(await response.json());
      expect(!!state.versions?.[0]?.approved).toBe(!late);
      expect(!!state.plan?.brand).toBe(!late);
    },
  );

  it('answers its schema with real facts, rereads files and branch, and probes agents once', async () => {
    const f = await fixture();
    const first = studioStateSchema.parse(await (await f.call('/api/studio')).json());
    expect(first.product).toEqual({ name: 'Fixture product', branch: 'fixture-branch' });
    expect(first.agents).toEqual({
      file: null,
      found: [{ id: 'codex', state: 'ready', version: '1.2.3' }],
    });
    expect(first.stack.state).toBe('stopped');
    expect(first.seeds).toEqual(['minimal']);
    expect(first.runs).toEqual({
      ...f.options.runner.all(),
      'post-merge': {
        state: 'failed',
        output: 'Snapshot failed before any problems could be listed; take it again.',
        problems: [],
        problemCount: 0,
      },
    });
    await writeAgentsFile(f.root, { default: 'codex', level: 'review', work: { coding: 'codex' } });
    execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/changed'], { cwd: f.root });
    mkdirSync(join(f.root, 'prototype', 'versions'), { recursive: true });
    writeFileSync(
      join(f.root, 'prototype', 'versions', 'C-001.json'),
      JSON.stringify({ change: 'C-001', versions: [] }),
    );
    const next = studioStateSchema.parse(await (await f.call('/api/studio')).json());
    expect(next.product.branch).toBe('changed');
    expect(next.agents.file?.level).toBe('review');
    expect(next.versions).toEqual([{ change: 'C-001', versions: [] }]);
    expect(f.detect).toHaveBeenCalledTimes(1);
  });

  it('reports the listed phone platforms and store IDs, and nothing when the config is not a literal', async () => {
    const f = await fixture();
    const read = async () =>
      studioStateSchema.parse(await (await f.call('/api/studio')).json()).platforms;
    expect(await read()).toBeUndefined();
    writeFileSync(
      join(f.root, 'buffcore.config.ts'),
      "export default defineProduct({ platforms: ['web', 'ios'] });\n",
    );
    mkdirSync(join(f.root, 'apps/app'), { recursive: true });
    writeFileSync(join(f.root, 'apps/app/package.json'), '{}');
    writeFileSync(
      join(f.root, 'apps/app/app.json'),
      JSON.stringify({
        expo: {
          ios: { bundleIdentifier: 'com.example.shop' },
          android: { package: 'com.acme.shop' },
        },
      }),
    );
    expect(await read()).toEqual({
      ios: { on: true, id: 'com.example.shop', placeholder: true },
      android: { on: false, id: 'com.acme.shop' },
    });
    writeFileSync(
      join(f.root, 'buffcore.config.ts'),
      'export default defineProduct({ platforms });',
    );
    expect(await read()).toBeUndefined();
  });

  it('requires the token for reads and writes, and refuses malformed levels', async () => {
    const { call, root } = await fixture();
    expect((await call('/api/studio', undefined, null)).status).toBe(403);
    expect((await call('/api/studio', undefined, 'wrong')).status).toBe(403);
    expect((await call('/api/level', { level: 'auto' }, null)).status).toBe(403);
    expect((await call('/api/level', { level: 'drive' })).status).toBe(400);
    expect(await readAgentsFile(root)).toBeNull();
  });

  it('creates defaults and changes only the level of an existing agents file', async () => {
    const { call, root } = await fixture('main');
    execFileSync('git', ['config', 'user.name', 'Person'], { cwd: root });
    execFileSync('git', ['config', 'user.email', 'person@example.test'], { cwd: root });
    expect((await call('/api/level', { level: 'auto' })).status).toBe(202);
    // A level change writes Skip permission prompts out: on, as a file that never named it is.
    expect(await readAgentsFile(root)).toEqual({
      default: 'claude',
      work: {},
      level: 'auto',
      neverAsk: true,
    });
    await writeAgentsFile(root, { default: 'codex', level: 'review', work: { coding: 'codex' } });
    const path = join(root, 'plan', 'agents.md');
    writeFileSync(path, `${readFileSync(path, 'utf8')}Keep this person's notes.\n`);
    expect((await call('/api/level', { level: 'lead' })).status).toBe(202);
    expect(await readAgentsFile(root)).toEqual({
      default: 'codex',
      work: { coding: 'codex' },
      level: 'lead',
      neverAsk: true,
    });
    expect(readFileSync(path, 'utf8')).toContain("Keep this person's notes.");
  }, 30_000); // two level saves, each a commit: seconds of git on a loaded Windows host

  it('uses the core command and stack routes for the Dev page', async () => {
    const { call, options, run } = await fixture();
    const begin = vi.spyOn(options.stack, 'begin').mockImplementation(() => {});
    const end = vi.spyOn(options.stack, 'end').mockImplementation(() => {});
    expect((await call('/api/stack', { action: 'start' })).status).toBe(202);
    expect((await call('/api/stack', { action: 'stop' })).status).toBe(202);
    expect(begin).toHaveBeenCalledOnce();
    expect(end).toHaveBeenCalledOnce();
    for (const id of ['migrate', 'seed:minimal'])
      expect((await call('/api/run', { id })).status).toBe(202);
    expect(run.mock.calls).toEqual([
      ['migrate', { program: 'ape', args: ['migrate'], json: false }],
      ['seed:minimal', { program: 'ape', args: ['seed', 'minimal'], json: false }],
    ]);
    expect((await call('/api/run', { id: 'seed:unlisted' })).status).toBe(400);
  });
});

describe('the studio is the only page', () => {
  it('keeps --studio as an accepted no-op with translated help', () => {
    const program = new Command();
    addUiCommand(program);
    const command = program.commands[0];
    expect(command?.opts().studio).toBeUndefined();
    command?.parseOptions(['--studio']);
    expect(command?.opts().studio).toBe(true);
  });

  it('does not accept a product-supplied --contained flag', async () => {
    const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
    addUiCommand(program);
    await expect(program.parseAsync(['node', 'ape', 'ui', '--contained'])).rejects.toThrow(
      "unknown option '--contained'",
    );
  });

  it('serves the built studio without an entry selector', async () => {
    const cli = temporary();
    mkdirSync(join(cli, 'dist', 'ui'), { recursive: true });
    writeFileSync(builtPage(cli), 'the-built-entries');
    expect(await pageScript(cli)).toBe('the-built-entries');
    expect(await pageScript(cli)).not.toContain('__apeStudio');
  });

  it.each([false, true])(
    'ape ui studio=%s chooses the correct entry and route table',
    async (studio) => {
      vi.useFakeTimers();
      const root = temporary();
      vi.spyOn(project, 'findRoot').mockReturnValue(root);
      vi.spyOn(project, 'loadProduct').mockResolvedValue({ name: 'Test' } as Awaited<
        ReturnType<typeof project.loadProduct>
      >);
      vi.spyOn(project, 'loadEnv').mockReturnValue({
        APE_API_PORT: 7700,
        APE_APP_URL: 'http://localhost:7702',
        APE_ADMIN_URL: 'http://localhost:7701',
        APE_API_URL: 'http://localhost:7700',
      } as ReturnType<typeof project.loadEnv>);
      vi.spyOn(runnerModule, 'startChild').mockImplementation(() => {
        const child = new EventEmitter() as ChildProcess;
        queueMicrotask(() => child.emit('close', 0));
        return child;
      });
      vi.spyOn(Stack.prototype, 'check').mockResolvedValue();
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const create = vi
        .spyOn(serverModule, 'createUiServer')
        .mockReturnValue({ once: () => undefined } as unknown as Server);
      vi.spyOn(serverModule, 'listenLocal').mockResolvedValue(7710);
      const shutdown = vi.spyOn(shutdownModule, 'installShutdown').mockImplementation(() => {});
      const closeFresh = vi.spyOn(FreshLooks.prototype, 'close');
      const before = { SIGINT: process.listeners('SIGINT'), SIGTERM: process.listeners('SIGTERM') };
      await ui({ studio, open: false, contained: true } as Parameters<typeof ui>[0]);
      // Ctrl+C stops the fresh turns too, whether it waits for them or forces.
      const handlers = shutdown.mock.calls[0]?.[0];
      await handlers?.force();
      expect(closeFresh).toHaveBeenCalledTimes(1);
      await handlers?.stop();
      expect(closeFresh).toHaveBeenCalledTimes(2);
      for (const signal of ['SIGINT', 'SIGTERM'] as const)
        for (const listener of process.listeners(signal)) {
          if (!before[signal].includes(listener)) process.removeListener(signal, listener);
        }
      const options = create.mock.calls[0]?.[0];
      expect(options?.contained).toBe(false);
      // Both invocations serve the studio and the same routes.
      const paths = options?.routes?.map((route) => route.path) ?? [];
      expect(paths.filter((path) => !path.startsWith('/api/chats'))).toEqual([
        '/api/comments',
        '/api/comments',
        '/api/merge',
        '/api/merge/preview/:change',
        '/api/merge/hold',
        '/api/merge/withdraw',
        '/api/worktree',
        '/api/save',
        '/api/approve',
        // S4: a person reopens an AI approval.
        '/api/prototype/reopen',
        '/api/agents',
        '/api/agents/check',
        '/api/prototype/scenes',
        '/api/prototype/comp',
        '/api/prototype/comp/picture/:name',
        '/api/structure/surface',
        '/api/outside',
        '/api/outside/merge',
        '/api/studio',
        '/api/level',
        // C3: the version notice and the person's choices about it.
        '/api/version',
        '/api/version',
        // SRC3: the start page's files, before the brief starts.
        '/api/studio/sources',
        '/api/studio/sources',
        '/api/studio/sources/remove',
        '/api/studio/sources/started',
        '/api/brand/icon',
        '/api/brand/icon',
        // C4: the heart's state and its answers.
        '/api/heart',
        '/api/heart',
        // C7: usage sharing's state, the person's acts and the install ID's two copies.
        '/api/usage',
        '/api/usage',
        '/api/usage/install',
        '/api/usage/log',
        '/api/usage/event',
        // C9: problem reports from the studio's sheet.
        '/api/report',
        '/api/report/draft',
        '/api/report/send',
        '/api/report/discard',
        '/api/fresh/:step',
        '/api/fresh/:step/answer',
        '/api/agents/review',
        // S1T: Fix or Not now for several findings at once, and Look again.
        '/api/fresh/:step/answers',
        '/api/fresh/:step/again',
        // CT14: the Content place's read and a draft from a template.
        '/api/content',
        '/api/content/draft',
      ]);
      expect(paths).toContain('/api/chats');
      // A passing full snapshot starts the critique as a fresh turn.
      expect(options?.onFullSnapshot).toBeTypeOf('function');
      const script = await options?.script();
      expect(script).not.toContain('__apeStudio');
      if (studio)
        expect(console.log).toHaveBeenCalledWith(
          expect.stringContaining('--studio is no longer needed'),
        );
      expect(script).toContain('/api/studio');
    },
  );
});

it('U13 rereads unsaved planning files once on each studio poll and omits unknown Git state', async () => {
  const f = await fixture();
  expect((await f.state()).plan?.unsaved).toEqual([]);
  mkdirSync(join(f.root, 'plan'), { recursive: true });
  writeFileSync(join(f.root, 'plan/brief.md'), '## The idea\nWrite');
  expect((await f.state()).plan?.unsaved).toEqual(['plan/brief.md']);
  expect((await f.state()).plan?.unsaved).toEqual(['plan/brief.md']);
  const missing = studioState(join(f.root, 'missing'), f.options, async () => []);
  expect((await missing()).plan).not.toHaveProperty('unsaved');
});
