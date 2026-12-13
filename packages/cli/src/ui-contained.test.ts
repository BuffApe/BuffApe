import './test/without-studio-lock.ts';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { type Chat, studioStateSchema, WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { CODEX_TURN_SHELL } from './commands/ui/chat/codex-overrides.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Runner, Start } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

const sandbox = resolve('.ape/sw1b1-contained');
const servers: Server[] = [];
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

async function fixture(
  agent: 'codex' | 'opencode',
  contained?: boolean,
  before?: (root: string) => Promise<void>,
) {
  const root = await mkdtemp(join(sandbox, 'product-'));
  await writeAgentsFile(root, { default: agent, work: {}, level: 'guide' });
  await before?.(root);
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const start = vi.fn<Start>(() => child);
  const detect = async () => [{ id: agent, state: 'ready' as const }];
  const engine = new ChatEngine(root, {
    start,
    detect,
    worktree: async (base, change) => {
      const tree = join(base, '.ape/worktrees', change);
      await mkdir(tree, { recursive: true });
      return tree;
    },
  });
  const facts = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { all: () => ({}) } as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const options = {
    ...facts,
    token: 'test-token',
    contained,
    script: async () => '',
    routes: [...chatRoutes(engine), ...studioRoutes(root, studioState(root, facts, detect))],
  };
  const server = createUiServer(options);
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (path: string, body?: unknown) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-ape-token': 'test-token', origin: `http://127.0.0.1:${port}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { root, engine, start, child, call, options };
}

it.each(
  (['codex', 'opencode'] as const).flatMap((agent) =>
    (['planning', 'loop'] as const).flatMap((work) =>
      [false, true].map((contained) => [agent, work, contained] as const),
    ),
  ),
)('%s %s is enabled only by the host contained=%s option', async (agent, work, contained) => {
  const f = await fixture(agent, contained);
  const created = await f.call('/api/chats', { work, page: 'plan', contained: !contained });
  const chat = (await created.json()) as Chat;
  for (const session of [undefined, 'session-1']) {
    const stored = f.engine.store.get(chat.id) as Chat;
    stored.session = session;
    f.engine.store.saveRetry(stored);
    expect(
      (
        await f.call(`/api/chats/${chat.id}/send`, {
          text: 'Write plan/brief.md',
          contained: !contained,
        })
      ).status,
    ).toBe(202);
    if (contained) {
      expect(f.start.mock.lastCall?.[0].args).toEqual([
        'exec',
        agent,
        ...buildArgs(agent, { work, session, folder: f.root, contained: true }),
      ]);
      f.child.emit('close', 1);
    } else {
      expect(f.start).not.toHaveBeenCalled();
      expect(f.engine.get(chat.id)?.messages.at(-1)?.text).toBe(
        `${agent === 'codex' ? 'Codex' : 'OpenCode'} can't take planning turns here yet; Claude Code can.`,
      );
    }
  }
  const state = studioStateSchema.parse(await (await f.call('/api/studio')).json());
  expect(state.contained).toBe(contained);
});

it.each([...WORK, 'loop'] as const)(
  'pins contained arguments for %s without bypass flags',
  (work) => {
    for (const session of [undefined, 'session-1']) {
      const args = buildArgs('codex', { work, session, contained: true });
      const files = args.filter((arg) => arg.startsWith('permissions.ape.filesystem='));
      expect(files).toHaveLength(1);
      expect(files[0]).toContain(
        `${JSON.stringify(join(realpathSync.native(process.cwd()), '.ape/comments'))}="deny"`,
      );
      expect(args).toEqual([
        'exec',
        '--ignore-rules',
        '-c',
        `projects={${JSON.stringify(realpathSync.native(process.cwd()))}={trust_level="trusted"}}`,
        ...files.flatMap((value) => ['-c', value]),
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
        '--json',
        ...(session ? [session] : []),
        '-',
      ]);
      const openCode = buildArgs('opencode', { work, session, contained: true });
      expect(openCode).toEqual([
        'run',
        '--format',
        'json',
        ...(session ? ['--session', session] : []),
        '--auto',
      ]);
      expect([...args, ...openCode].join(' ')).not.toMatch(
        /--sandbox|sandbox_mode|danger-full-access|--dangerously|bypassPermissions|--approve-for-me/,
      );
      expect(buildArgs('claude', { work, session, contained: true })).toEqual(
        buildArgs('claude', { work, session }),
      );
    }
  },
);

it.each(['environment', 'settings', 'file', 'script'] as const)(
  'a product cannot claim containment through a %s',
  async (input) => {
    const f = await fixture('codex', undefined, async (root) => {
      if (input === 'environment') {
        for (const name of ['APE_CONTAINED', 'APE_UI_CONTAINED', 'BUFFCORE_CONTAINED', 'CONTAINED'])
          vi.stubEnv(name, 'true');
      } else if (input === 'settings') {
        await writeFile(
          join(root, 'plan/agents.md'),
          '---\ndefault: codex\nlevel: guide\ncontained: true\n---\n',
        );
      } else if (input === 'file') {
        await writeFile(
          join(root, 'buffcore.config.ts'),
          'export default { contained: true, studio: { contained: true } };',
        );
        await writeFile(join(root, 'contained.json'), '{"contained":true}');
      } else {
        await writeFile(
          join(root, 'package.json'),
          '{"contained":true,"scripts":{"ui":"ape ui --contained"}}',
        );
      }
    });
    const chat = (await (
      await f.call('/api/chats', { work: 'planning', page: 'plan' })
    ).json()) as Chat;
    await f.call(`/api/chats/${chat.id}/send`, { text: 'Write the brief', contained: true });
    expect(f.start).not.toHaveBeenCalled();
    expect(f.engine.get(chat.id)?.messages.at(-1)?.text).toContain(
      "Codex can't take planning turns",
    );
    expect((await (await f.call('/api/studio')).json()).contained).toBe(false);
  },
);

it('snapshots the host option before any request runs', async () => {
  const f = await fixture('codex', false);
  f.options.contained = true;
  expect((await (await f.call('/api/studio')).json()).contained).toBe(false);
});

it('does not carry a contained chat session into an uncontained server', async () => {
  const f = await fixture('codex', true);
  const chat = (await (await f.call('/api/chats', { work: 'loop', page: 'plan' })).json()) as Chat;
  await f.call(`/api/chats/${chat.id}/send`, { text: 'Write a brief' });
  f.child.emit('close', 1);
  const server = createUiServer({ ...f.options, contained: false });
  servers.push(server);
  const port = await listenLocal(server, 0);
  await fetch(`http://127.0.0.1:${port}/api/chats/${chat.id}/send`, {
    method: 'POST',
    headers: { 'x-ape-token': 'test-token', origin: `http://127.0.0.1:${port}` },
    body: JSON.stringify({ text: 'Continue', contained: true }),
  });
  expect(f.start).toHaveBeenCalledOnce();
  expect(f.engine.get(chat.id)?.messages.at(-1)?.text).toContain("Codex can't take planning turns");
});
