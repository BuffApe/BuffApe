// The hooks C7 added after the first set (usage.test.ts): each records its event through `track`
// when sharing is on, and nothing at all when it is off.
import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { letter, star } from './commands/community.ts';
import { tracking } from './commands/server/deploy-result.ts';
import { size } from './commands/size.ts';
import { agentsRoute } from './commands/ui/agents-route.ts';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { heartRoutes } from './commands/ui/heart-route.ts';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';
import { Stack } from './commands/ui/stack.ts';
import { markShown } from './commands/update-notice.ts';
import { addUsageCommand, usageAnswer } from './commands/usage.ts';
import { updateState } from './community-state.ts';
import { clearProducts, product } from './test/autopilot-fixture.ts';
import { resetUsageSender, setSurface } from './usage.ts';
import {
  agentConnected,
  agentKind,
  changeMerged,
  finishedAfter,
  previewWatch,
  studioOpened,
  turnFinished,
} from './usage-events.ts';
import { readLog } from './usage-log.ts';

let home = '';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ape-usage-hooks-'));
  vi.stubEnv('APE_CONFIG_HOME', home);
  vi.stubEnv('APE_COMMUNITY_URL', 'http://127.0.0.1:9');
  for (const name of ['CI', 'DO_NOT_TRACK', 'APE_USAGE', 'APE_SURFACE']) vi.stubEnv(name, '');
  return () => rmSync(home, { recursive: true, force: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetUsageSender();
});
afterAll(clearProducts);

const sharingIs = (answer: 'on' | 'off') => usageAnswer(answer, { home, print: () => {} });
const events = () => readLog(home).map(({ name, props }) => ({ name, ...props }));

describe.each(['on', 'off'] as const)('sharing %s', (answer) => {
  const on = answer === 'on';
  beforeEach(() => sharingIs(answer));

  it('ape size: check_finished for sizes, ok while every file fits', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-usage-size-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      writeFileSync(join(dir, 'small.ts'), 'export {};\n');
      size(dir);
      writeFileSync(join(dir, 'long.ts'), 'export {};\n'.repeat(301));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      size(dir);
    } finally {
      process.exitCode = undefined;
      rmSync(dir, { recursive: true, force: true });
    }
    expect(events()).toEqual(
      on
        ? [
            { name: 'check_finished', surface: 'terminal', kind: 'sizes', ok: true },
            { name: 'check_finished', surface: 'terminal', kind: 'sizes', ok: false },
          ]
        : [],
    );
  });

  it('a studio turn: agent_turn_finished with the agent, the range and how it ended, never text', () => {
    const run = {
      chat: { id: 'c1', agent: 'codex', messages: [] },
      launched: true,
      startedAt: Date.now() - 5000,
      stopped: true,
    } as unknown as Active;
    recordTurnEnd(run, true);
    expect(events()).toEqual(
      on
        ? [
            {
              name: 'agent_turn_finished',
              surface: 'terminal',
              agent: 'codex',
              ok: false,
              seconds: expect.any(String),
              stopped: true,
            },
          ]
        : [],
    );
  });

  it('adding an agent in the studio: agent_connected', async () => {
    const root = product(`usage-${answer}`);
    const send = (change: object) =>
      agentsRoute(root).handle({ params: {}, body: async () => change } as never);
    expect(await send({ role: 'added', agent: 'amp', on: true })).toMatchObject({ status: 202 });
    await send({ role: 'loop', agent: 'codex' });
    expect(events()).toEqual(
      on ? [{ name: 'agent_connected', surface: 'terminal', agent: 'acp', ok: true }] : [],
    );
  });

  it("the studio's preview: preview_started once per start, when the app first answers", async () => {
    let answers = false;
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      exitCode: null,
    }) as unknown as ChildProcess;
    const exec = async () => ({ stdout: '' });
    const stack = new Stack(
      mkdtempSync(join(tmpdir(), 'ape-usage-stack-')),
      { api: 'http://127.0.0.1:1/', admin: 'http://127.0.0.1:2/', app: 'http://127.0.0.1:3/' },
      () => child,
      async () => answers,
      exec as never,
    );
    stack.begin();
    await vi.waitFor(() => expect(stack.info().state).toBe('starting'));
    answers = true;
    await stack.check(true);
    await stack.check(true);
    child.emit('close');
    expect(events()).toEqual(
      on
        ? [
            {
              name: 'preview_started',
              surface: 'terminal',
              ok: true,
              seconds: expect.any(String),
              target: 'web',
            },
          ]
        : [],
    );
  });
});

// The listed events whose hook points are one `track` line inside a larger command.
describe.each(['on', 'off'] as const)('listed events, sharing %s', (answer) => {
  const on = answer === 'on';
  beforeEach(() => sharingIs(answer));
  const expected = (list: object[]) => expect(events()).toEqual(on ? list : []);

  it('a deploy: deploy_finished with ok and first', () => {
    const deploy = tracking();
    deploy.seen.first = true;
    deploy.end({ result: 'deployed' });
    tracking().end({ result: 'refused', error: 'no' });
    expected([
      { name: 'deploy_finished', surface: 'terminal', ok: true, first: true },
      { name: 'deploy_finished', surface: 'terminal', ok: false, first: false },
    ]);
  });

  it('the update line shown: update_notice with the pin and the newest release', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-usage-notice-'));
    try {
      writeFileSync(join(dir, 'buffcore.config.ts'), "export default { buffcore: '0.9.0' };\n");
      updateState((state) => {
        state.lastCheck = {
          at: '2026-12-12T00:00:00.000Z',
          registry: 'https://registry.example.test',
          latest: { version: '0.9.1', repository: null, highlights: null },
        };
      }, home);
      markShown(dir, { home });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expected([
      { name: 'update_notice', surface: 'terminal', action: 'shown', from: '0.9.0', to: '0.9.1' },
    ]);
  });

  it('the star, the letter and the heart: community_action', async () => {
    const quiet = { home, print: () => {} };
    const fetch = (async () => new Response(null, { status: 202 })) as typeof globalThis.fetch;
    star('done', quiet);
    star('no', quiet);
    await letter('me@example.test', { ...quiet, fetch });
    const post = heartRoutes(home, { home }).find((r) => r.method === 'POST') as UiRoute;
    const send = (body: unknown) =>
      post.handle({ hosted: false, body: async () => body } as unknown as UiRequest);
    await send({ action: 'opened' });
    await send({ action: 'win' });
    expected([
      { name: 'community_action', surface: 'terminal', action: 'star' },
      { name: 'community_action', surface: 'terminal', action: 'letter' },
      { name: 'community_action', surface: 'studio', action: 'heart_opened' },
    ]);
  });
});

describe('the helpers', () => {
  beforeEach(() => sharingIs('on'));

  it('agentKind names the three direct agents and calls any other acp', () => {
    expect(['claude', 'codex', 'opencode', 'amp'].map(agentKind)).toEqual([
      'claude-code',
      'codex',
      'opencode',
      'acp',
    ]);
  });

  it('turnFinished, agentConnected and previewWatch record only what they should', () => {
    turnFinished('claude', Date.now(), false, false);
    agentConnected({ role: 'added', agent: 'amp', on: false });
    agentConnected({ role: 'loop', agent: 'codex' });
    agentConnected({ role: 'added', agent: 'amp', on: true }, 'agent_not_acp');
    const told = previewWatch(0, () => 90_000);
    told(false);
    told(true);
    expect(readLog(home).map(({ name, props }) => [name, 'ok' in props && props.ok])).toEqual([
      ['agent_turn_finished', true],
      ['agent_connected', false],
      ['preview_started', false],
    ]);
  });
});

describe("the first hooks' helpers", () => {
  beforeEach(() => sharingIs('on'));
  afterEach(() => setSurface(undefined));

  it('studioOpened, finishedAfter and changeMerged tell only lists and ranges', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-usage-git-'));
    try {
      const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
          cwd: dir,
          encoding: 'utf8',
        }).trim();
      git('init', '-q');
      writeFileSync(join(dir, 'a.ts'), 'a\n');
      git('add', '.');
      git('commit', '-qm', 'one');
      writeFileSync(join(dir, 'b.ts'), 'b\n');
      git('add', '.');
      git('commit', '-qm', 'two');
      await changeMerged(dir, { ok: true, commit: git('rev-parse', 'HEAD') });
      await changeMerged(dir, { ok: false });
      await changeMerged(dir, { ok: true, commit: 'not-a-commit' });
      const finished = finishedAfter(Date.now());
      finished(true);
      finished(false);
      await studioOpened(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(events().map(({ name, surface }) => [name, surface])).toEqual([
      ['change_merged', 'terminal'],
      ['create_finished', 'terminal'],
      ['studio_opened', 'studio'],
    ]);
    expect(events()[2]).toMatchObject({ agent: 'none', level: 'guide' });
  });
});

describe('addUsageCommand', () => {
  it('adds ape usage and its six commands; ape usage on and off answer', async () => {
    const program = new Command().exitOverride();
    addUsageCommand(program);
    const usage = program.commands.find((command) => command.name() === 'usage');
    expect(usage?.commands.map((command) => command.name())).toEqual([
      'on',
      'off',
      'log',
      'sample',
      'reset-id',
      'forget',
    ]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await program.parseAsync(['usage', 'on'], { from: 'user' });
    await program.parseAsync(['usage', 'off'], { from: 'user' });
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
