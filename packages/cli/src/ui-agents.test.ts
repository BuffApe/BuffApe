import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { type AgentsFile, type FoundAgent, WORK } from '@buffcore/contracts/workbench';
import { Command } from 'commander';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentFor, readAgentsFile, writeAgentsFile } from './commands/agents-file.ts';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { AGENT_DEFS } from './commands/ui/chat/defs.ts';
import * as discovery from './commands/ui/chat/find.ts';
import { agentStart } from './commands/ui/chat/process.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import type { Start } from './commands/ui/runner.ts';
import { addWhoCommand, who, whoResult } from './commands/who.ts';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', () => ({ findRoot: () => fixture.root }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: vi.fn(),
}));
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof fs>();
  return {
    ...actual,
    readFile: vi.fn(actual.readFile),
    default: { ...actual, readFile: vi.fn(actual.readFile) },
  };
});

// All test files stay in this worktree, including the product used by the command.
const sandbox = resolve('.ape', 'br31a-tests');
const codexHome = join(sandbox, 'codex-home');
const settings: AgentsFile = {
  default: 'claude',
  work: { coding: 'codex', validation: 'claude' },
  level: 'guide',
};
const ready: FoundAgent[] = [
  { id: 'claude', state: 'ready' },
  { id: 'codex', state: 'ready' },
];
const chosenSettings = {
  ...settings,
  modelAgent: Object.fromEntries(
    WORK.map((work) => [work, settings.work[work] ?? settings.default]),
  ),
};

beforeAll(async () => {
  await fs.mkdir(sandbox, { recursive: true });
  await fs.mkdir(codexHome);
  await fs.writeFile(join(codexHome, 'config.toml'), '[windows]\nsandbox = "elevated"\n');
});
beforeEach(() => {
  vi.stubEnv('CODEX_HOME', codexHome);
  vi.stubEnv('LC_ALL', 'en');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  process.exitCode = 0;
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${process.platform === 'win32' ? '\\' : '/'}`))
    throw new Error('outside worktree');
  await fs.rm(sandbox, { recursive: true, force: true });
});

async function product(text?: string): Promise<string> {
  const root = await fs.mkdtemp(join(sandbox, 'product-'));
  fixture.root = root;
  if (text !== undefined) {
    await fs.mkdir(join(root, 'plan'));
    await fs.writeFile(join(root, 'plan', 'agents.md'), text);
  }
  return root;
}

type Reply = { code?: number | null; error?: string; output?: string };
function fakeStart(reply: (bin: string, args: string[]) => Reply = () => ({ output: '2.2.0' })) {
  return vi.fn<Start>((spec) => {
    const child = new EventEmitter() as ChildProcess;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    Object.assign(child, { stdout, stderr, exitCode: null });
    queueMicrotask(() => {
      const result = reply(spec.args[1] as string, spec.args.slice(2));
      if (result.error)
        child.emit('error', Object.assign(new Error('probe failed'), { code: result.error }));
      else {
        stdout.write(result.output ?? '');
        stderr.write('private status output');
      }
      child.emit('close', result.code === undefined ? 0 : result.code);
    });
    return child;
  });
}

describe('one agent choice', () => {
  it.each(['en', 'es'])(
    'who explains why a saved model falls back to the default in %s',
    async (locale) => {
      const root = await product();
      await writeAgentsFile(root, {
        ...settings,
        default: 'opencode',
        work: {},
        model: { coding: 'vendor/model' },
        effort: { coding: 'high' },
      });
      vi.spyOn(discovery, 'findAgents').mockResolvedValue([{ id: 'opencode', state: 'ready' }]);
      expect((await whoResult('coding', root, async () => [])).choices.coding).toMatchObject({
        model: 'auto',
        effort: 'auto',
      });
      for (const args of [
        ['init', '-qb', 'main'],
        ['config', 'user.email', 'person@example.test'],
        ['config', 'user.name', 'Person'],
        ['config', 'core.hooksPath', '.no-hooks'],
        ['add', 'plan/agents.md'],
        ['commit', '-qm', 'person chooses overrides'],
      ])
        execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
      await writeAgentsFile(root, {
        ...settings,
        default: 'opencode',
        work: {},
        model: { coding: 'unsaved-model' },
        effort: { coding: 'low' },
      });
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.stubEnv('LC_ALL', locale);
      await who('coding', { json: true });
      const result = JSON.parse(String(log.mock.calls[0]?.[0]));
      expect(result.settings).toMatchObject({
        model: { coding: 'vendor/model' },
        effort: { coding: 'high' },
      });
      expect(result.choices.coding).toMatchObject({
        agent: 'opencode',
        model: 'auto',
        effort: 'high',
      });
      const notice =
        locale === 'en'
          ? 'Model and effort are not supported by this agent; its defaults apply.'
          : 'Este agente no admite el modelo ni el esfuerzo; se usan sus valores predeterminados.';
      expect(result.choices.coding.notice).toBe(notice);
      log.mockClear();
      await who('coding', {});
      const text = log.mock.calls.flat().join('\n');
      expect(text).toContain(
        locale === 'en'
          ? "model: the agent's default effort: high"
          : 'modelo: el valor predeterminado del agente esfuerzo: high',
      );
      expect(text).not.toContain('vendor/model');
      expect(text).toContain(notice);
      log.mockClear();
      await who('loop', {});
      expect(log.mock.calls.flat().join('\n')).toContain(
        locale === 'en' ? "the agent's default" : 'el valor predeterminado del agente',
      );
      expect(log.mock.calls.flat().join('\n')).not.toContain('vendor/model');
    },
  );

  it('keeps a fixed model on the asked agent and uses Auto on a takeover', () => {
    const fixed = {
      ...chosenSettings,
      model: { coding: 'gpt-6.1-sol' },
      effort: { coding: 'high' as const },
    };
    expect(agentFor('coding', fixed, ready)).toMatchObject({
      model: 'gpt-6.1-sol',
      effort: 'high',
    });
    expect(agentFor('coding', fixed, [])).toMatchObject({
      agent: 'claude',
      model: 'auto',
      effort: 'high',
    });
    for (const work of ['planning', 'loop'] as const)
      expect(agentFor(work, fixed, ready)).toMatchObject({ model: 'auto', effort: 'auto' });
    expect(
      agentFor(
        'coding',
        { ...fixed, model: { coding: 'auto' }, effort: { coding: 'auto' } },
        ready,
      ),
    ).toMatchObject({ model: 'auto', effort: 'auto' });
  });

  it.each([...WORK.filter((work) => !['coding', 'validation'].includes(work)), 'loop'] as const)(
    'unassigned %s uses the default',
    (work) => {
      expect(agentFor(work, chosenSettings, ready)).toEqual({
        agent: 'claude',
        asked: 'claude',
        tookOver: false,
        sameAsCoder: false,
        model: 'auto',
        effort: 'auto',
      });
    },
  );

  it('honours an available assignment', () => {
    expect(agentFor('coding', chosenSettings, ready)).toEqual({
      agent: 'codex',
      asked: 'codex',
      tookOver: false,
      sameAsCoder: false,
      model: 'auto',
      effort: 'auto',
    });
  });

  it.each(['signin', 'missing', 'soon', 'setup'] as const)(
    'hands %s assignments over to the default',
    (state) => {
      expect(agentFor('coding', chosenSettings, [{ id: 'codex', state }])).toEqual({
        agent: 'claude',
        asked: 'codex',
        tookOver: true,
        sameAsCoder: false,
        model: 'auto',
        effort: 'auto',
      });
    },
  );

  it('hands over an agent absent from discovery, even if the default also needs attention', () => {
    expect(agentFor('coding', settings, []).tookOver).toBe(true);
    expect(agentFor('loop', settings, []).tookOver).toBe(false);
  });

  it('warns when validation and coding resolve to the same agent, including takeovers', () => {
    expect(agentFor('validation', settings, ready).sameAsCoder).toBe(false);
    expect(agentFor('validation', settings, []).sameAsCoder).toBe(true);
    const same = { ...settings, work: { coding: 'codex', validation: 'codex' } } as const;
    expect(agentFor('validation', same, ready).sameAsCoder).toBe(true);
    const fallback = { ...settings, work: { validation: 'codex' } } as const;
    expect(agentFor('validation', fallback, []).sameAsCoder).toBe(true);
  });
});

describe('plan/agents.md', () => {
  it.each(['\n', '\r\n'])('round-trips an old file byte-identically (%j)', async (eol) => {
    const text =
      '---\ndefault: claude\nwork:\n  coding: codex\n  validation: claude\nlevel: guide\n---\n# Body  \n'.replaceAll(
        '\n',
        eol,
      );
    const root = await product(text);
    await writeAgentsFile(root, (await readAgentsFile(root)) as AgentsFile);
    expect(await fs.readFile(join(root, 'plan/agents.md'), 'utf8')).toBe(text);
  });

  it('round-trips fixed overrides without changing the body', async () => {
    const root = await product('---\ndefault: claude\n---\n# Body\n');
    const fixed = {
      ...settings,
      model: { coding: 'sonnet-5-5' },
      effort: { coding: 'high' as const },
    };
    await writeAgentsFile(root, fixed);
    expect(await readAgentsFile(root)).toEqual(fixed);
    expect(await fs.readFile(join(root, 'plan/agents.md'), 'utf8')).toMatch(/---\n# Body\n$/);
  });

  it('returns null only for a missing file', async () => {
    expect(await readAgentsFile(await product())).toBeNull();
    const root = await product();
    await fs.mkdir(join(root, 'plan', 'agents.md'), { recursive: true });
    await expect(readAgentsFile(root)).rejects.toThrow();
  });

  it.each([
    'no front matter',
    '---\ndefault: unknown\n---\nbody',
    '---\ndefault: [\n---\nbody',
    '---\nlevel: lead\n---\nbody',
  ])('refuses malformed front matter without leaking it: %s', async (text) => {
    await expect(readAgentsFile(await product(text))).rejects.toThrow('agents_file_invalid');
  });

  it.each(['\n', '\r\n'])('writes only the header and keeps body bytes (%j)', async (eol) => {
    const body = `${eol}# My agents${eol}${eol}Keep trailing spaces.  ${eol}---${eol}End`;
    const root = await product(`---${eol}default: claude${eol}---${eol}${body}`);
    await writeAgentsFile(root, settings);
    expect(await readAgentsFile(root)).toEqual(settings);
    const text = await fs.readFile(join(root, 'plan', 'agents.md'), 'utf8');
    expect(text.slice(text.indexOf(`${eol}---${eol}`) + `${eol}---${eol}`.length)).toBe(body);
  });

  it('creates a file and refuses invalid settings before writing', async () => {
    const root = await product();
    await writeAgentsFile(root, settings);
    expect(await readAgentsFile(root)).toEqual(settings);
    await expect(
      writeAgentsFile(root, { ...settings, default: 'unknown' } as unknown as AgentsFile),
    ).rejects.toThrow();
    expect(await readAgentsFile(root)).toEqual(settings);
  });

  it('repairs an invalid header and preserves an existing body without a header', async () => {
    for (const text of ['---\ndefault: unknown\n---\n# Body\n', '# Body\n']) {
      const root = await product(text);
      await writeAgentsFile(root, settings);
      expect(await readAgentsFile(root)).toEqual(settings);
      expect(await fs.readFile(join(root, 'plan', 'agents.md'), 'utf8')).toMatch(/---\n# Body\n$/);
    }
  });
});

describe('agent CLIs on this computer', () => {
  it.each(['claude', 'codex'] as const)(
    '%s overrides survive an unfamiliar Windows shim on start and resume',
    async (agent) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      const root = await product();
      const bin = await fs.mkdtemp(join(sandbox, 'override-bin-'));
      const system = await fs.mkdtemp(join(sandbox, 'override-system-'));
      await fs.mkdir(join(system, 'System32'));
      await fs.writeFile(join(system, 'System32', 'cmd.exe'), 'fixture');
      await fs.writeFile(join(bin, `${agent}.cmd`), '@echo off\r\nunknown-wrapper %*\r\n');
      try {
        Object.defineProperty(process, 'platform', { value: 'win32' });
        vi.mocked(spawn).mockReturnValue(new EventEmitter() as ChildProcess);
        const start = agentStart(root, { PATH: bin, SYSTEMROOT: system });
        for (const session of [undefined, 'session-1']) {
          const args = buildArgs(agent, {
            work: 'design',
            folder: root,
            session,
            model: 'vendor/model-1.2:fast',
            effort: 'high',
          });
          start({ program: 'pnpm', args: ['exec', agent, ...args], json: true }, root);
          const command = vi.mocked(spawn).mock.calls.at(-1)?.[0];
          expect(command).toContain('"vendor/model-1.2:fast"');
          expect(command).toContain(
            agent === 'claude' ? '--effort high' : 'model_reasoning_effort=""high""',
          );
          if (session) expect(command).toContain(session);
        }
        vi.mocked(spawn).mockClear();
        expect(() =>
          start(
            { program: 'pnpm', args: ['exec', agent, '--model', 'bad&command'], json: true },
            root,
          ),
        ).toThrow();
        expect(spawn).not.toHaveBeenCalled();
      } finally {
        if (descriptor) Object.defineProperty(process, 'platform', descriptor);
      }
    },
  );

  it.each(['win32', 'linux'])(
    'launches fixed commands and discards status streams on %s',
    async (platform) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      const root = await product();
      const bin = await fs.mkdtemp(join(sandbox, 'external-bin-'));
      const systemRoot = await fs.mkdtemp(join(sandbox, 'external-windows-'));
      await fs.mkdir(join(systemRoot, 'System32'));
      await fs.writeFile(join(systemRoot, 'System32', 'cmd.exe'), '', { mode: 0o755 });
      vi.stubEnv('SystemRoot', systemRoot);
      for (const id of ['claude', 'codex', 'opencode'])
        await fs.writeFile(join(bin, `${id}${platform === 'win32' ? '.cmd' : ''}`), '', {
          mode: 0o755,
        });
      vi.stubEnv('PATH', bin);
      vi.stubEnv('HTTPS_PROXY', 'https://own-proxy.invalid');
      vi.stubEnv('APE_UI_TOKEN', 'not-for-the-agent');
      vi.stubEnv('PRODUCT_SECRET', 'not-for-the-agent');
      await fs.writeFile(join(root, '.env'), 'PRODUCT_SECRET=fixture-product-value\n');
      const start = fakeStart();
      vi.mocked(spawn).mockImplementation(() =>
        start(
          { program: 'pnpm', args: ['exec', 'claude', '--version'], json: false },
          process.cwd(),
        ),
      );
      try {
        Object.defineProperty(process, 'platform', { value: platform });
        await discovery.findAgents(undefined, root);
        const calls = vi.mocked(spawn).mock.calls;
        expect(calls).toHaveLength(5);
        if (platform === 'win32') {
          expect(calls[0]?.[0]).toBe(`"${join(bin, 'claude.cmd')}" --version`);
          expect(calls[3]?.[0]).toBe(`"${join(bin, 'claude.cmd')}" auth status`);
          expect(calls[3]?.[1]).toMatchObject({
            shell: expect.stringMatching(/cmd\.exe$/i),
            stdio: ['ignore', 'ignore', 'ignore'],
          });
        } else {
          expect(calls[0]?.slice(0, 2)).toEqual([join(bin, 'claude'), ['--version']]);
          expect(calls[3]?.slice(0, 2)).toEqual([join(bin, 'claude'), ['auth', 'status']]);
          expect(calls[3]?.[2]).toMatchObject({ stdio: ['ignore', 'ignore', 'ignore'] });
        }
        const options = calls[0]?.[platform === 'win32' ? 1 : 2];
        expect(options).toMatchObject({
          env: {
            NoDefaultCurrentDirectoryInExePath: '1',
            HTTPS_PROXY: 'https://own-proxy.invalid',
          },
        });
        expect(JSON.stringify(options)).not.toContain('not-for-the-agent');
      } finally {
        if (descriptor) Object.defineProperty(process, 'platform', descriptor);
      }
    },
  );

  it('uses fixed version/status commands, returns every agent, and never starts unsupported CLIs', async () => {
    const start = fakeStart();
    const found = await discovery.findAgents(start);
    // Twenty agents: an ACP agent is ready at any version when its row names no minimum.
    expect(found).toHaveLength(AGENT_DEFS.length);
    expect(found.slice(0, 3).map((a) => [a.id, a.state])).toEqual([
      ['claude', 'ready'],
      ['codex', 'ready'],
      ['opencode', 'ready'],
    ]);
    expect(found.some((a) => a.state === 'soon')).toBe(false);
    expect(start.mock.calls.map(([s]) => s.args)).toEqual(
      expect.arrayContaining([
        ['exec', 'claude', '--version'],
        ['exec', 'claude', 'auth', 'status'],
        ['exec', 'codex', '--version'],
        ['exec', 'codex', 'login', 'status'],
        ['exec', 'opencode', '--version'],
      ]),
    );
    const acp = AGENT_DEFS.filter(
      (def) => def.acp && (!def.os || def.os.includes(process.platform)),
    );
    expect(start).toHaveBeenCalledTimes(5 + acp.length);
    for (const [spec] of start.mock.calls)
      expect(spec.args.every((word) => /^[a-z-]+$/.test(word))).toBe(true);
    expect(JSON.stringify(found)).not.toContain('private');
  });

  it('reports ENOENT as missing and a status exit of 1 as signin, discarding output', async () => {
    const start = fakeStart((bin, args) =>
      bin === 'claude'
        ? { error: 'ENOENT' }
        : args[0] === 'login'
          ? { code: 1, output: 'private account' }
          : { output: '2.2.0' },
    );
    const found = await discovery.findAgents(start);
    expect(found[0]).toEqual({ id: 'claude', state: 'missing' });
    expect(found[1]).toEqual({ id: 'codex', state: 'signin', version: '2.2.0' });
    expect(found[2]).toEqual({ id: 'opencode', state: 'ready', version: '2.2.0' });
    expect(JSON.stringify(found)).not.toMatch(/private|account/);
  });

  it('reports Windows command-not-found exits as missing', async () => {
    expect((await discovery.findAgents(fakeStart(() => ({ code: 9009 }))))[0]?.state).toBe(
      'missing',
    );
  });

  it.each([{ code: 1 }, { code: null }, { error: 'EACCES' }])(
    'does not call a failed version probe ready: %j',
    async (reply) => {
      expect((await discovery.findAgents(fakeStart(() => reply)))[0]?.state).toBe('signin');
    },
  );

  it('does not start status for an old or unreadable version', async () => {
    const start = fakeStart((bin) => ({ output: bin === 'claude' ? '2.1.40' : 'unknown version' }));
    const found = (await discovery.findAgents(start)).slice(0, 3);
    expect(found.every((agent) => agent.state === 'old')).toBe(true);
    // Version probes only: three direct agents and every ACP agent on this system, no status.
    expect(start.mock.calls.every(([s]) => s.args[2] === '--version')).toBe(true);
  });

  it('accepts exact minimums, newer patches and newer majors', async () => {
    const start = fakeStart((bin) => ({
      output: AGENT_DEFS.find((def) => def.bin === bin)?.minimum ?? '',
    }));
    expect(
      (await discovery.findAgents(start)).slice(0, 3).every((agent) => agent.state === 'ready'),
    ).toBe(true);
    expect((await discovery.findAgents(fakeStart(() => ({ output: 'v2.1.42' }))))[0]?.state).toBe(
      'ready',
    );
  });

  it('handles the CLI disappearing between version and status', async () => {
    const start = fakeStart((_, args) =>
      args[0] === '--version' ? { output: '2.2.0' } : { error: 'ENOENT' },
    );
    expect(
      (await discovery.findAgents(start)).slice(0, 2).every((agent) => agent.state === 'missing'),
    ).toBe(true);
  });

  it('does not hang or show ready when a version command never finishes', async () => {
    vi.useFakeTimers();
    const start = vi.fn<Start>(
      () =>
        Object.assign(new EventEmitter(), {
          stdout: new PassThrough(),
          stderr: new PassThrough(),
          exitCode: null,
        }) as unknown as ChildProcess,
    );
    try {
      const result = discovery.findAgents(start);
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await result).slice(0, 3).every((agent) => agent.state === 'signin')).toBe(true);
      expect(start.mock.calls.every(([s]) => s.args[2] === '--version')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Codex machine setup (UX-022)', () => {
  async function setup(config?: string, platform = 'win32') {
    const root = await product();
    const home = await fs.mkdtemp(join(sandbox, 'codex-'));
    if (config !== undefined) await fs.writeFile(join(home, 'config.toml'), config);
    vi.stubEnv('CODEX_HOME', home);
    vi.stubGlobal('process', Object.create(process, { platform: { value: platform } }));
    return { root, home };
  }

  it.each([
    undefined,
    '',
    '[windows]\nsandbox = "unelevated"',
    '[windows]\nsandbox = "unknown"',
    '# [windows]\n# sandbox = "elevated"',
    '[profiles.windows]\nsandbox = "elevated"',
    '[windows]\nsandbox = "elevated"\nsandbox = "unelevated"',
    '[windows]\nsandbox = "elevated" garbage',
    '[windows\nsandbox = "elevated"',
    'note = """\n[windows]\nsandbox = "elevated"\n"""',
  ])('never calls an unknown or incomplete Windows setup ready: %j', async (config) => {
    const { root, home } = await setup(config);
    const reads = vi.spyOn(await import('node:fs/promises'), 'readFile');
    reads.mockClear();
    const found = await discovery.findAgents(fakeStart(), root);
    expect(found.find((a) => a.id === 'codex')).toEqual({
      id: 'codex',
      state: 'setup',
      version: '2.2.0',
    });
    expect(found.find((a) => a.id === 'claude')?.state).toBe('ready');
    expect(reads.mock.calls.map(([path]) => path)).toEqual([join(home, 'config.toml')]);
  });

  it.each([
    '[windows]\nsandbox = "elevated"',
    "[windows]\r\nsandbox = 'elevated' # provisioned\r\n[other]\nsandbox = 'unelevated'",
    'windows.sandbox = "elevated"',
  ])('recognizes the elevated setting Codex saves: %s', async (config) => {
    const { root } = await setup(config);
    const found = await discovery.findAgents(fakeStart(), root);
    expect(found.find((a) => a.id === 'codex')?.state).toBe('ready');
  });

  it('keeps sign-in status after setup is confirmed', async () => {
    const { root } = await setup('[windows]\nsandbox = "elevated"');
    const start = fakeStart((_, args) => (args[0] === 'login' ? { code: 1 } : { output: '2.2.0' }));
    expect((await discovery.findAgents(start, root)).find((a) => a.id === 'codex')?.state).toBe(
      'signin',
    );
  });

  it('treats an unreadable config as needing setup', async () => {
    const { root, home } = await setup();
    await fs.mkdir(join(home, 'config.toml'));
    expect(
      (await discovery.findAgents(fakeStart(), root)).find((a) => a.id === 'codex')?.state,
    ).toBe('setup');
  });

  it('does not mistake having WSL installed for running the studio inside it', async () => {
    const { root } = await setup();
    vi.stubEnv('WSL_DISTRO_NAME', 'fixture');
    expect(
      (await discovery.findAgents(fakeStart(), root)).find((a) => a.id === 'codex')?.state,
    ).toBe('setup');
  });

  it.each(['linux', 'darwin'])(
    'leaves non-Windows detection alone on %s (including WSL)',
    async (platform) => {
      const { root } = await setup(undefined, platform);
      const reads = vi.spyOn(await import('node:fs/promises'), 'readFile');
      reads.mockClear();
      expect(
        (await discovery.findAgents(fakeStart(), root)).find((a) => a.id === 'codex')?.state,
      ).toBe('ready');
      expect(reads).not.toHaveBeenCalled();
    },
  );
});

describe('ape who and MCP', () => {
  it.each(
    ['takeover', 'reassigned', 'missing', 'damaged'].flatMap((state) =>
      ['en', 'es'].flatMap((locale) =>
        [undefined, 'auto'].map((model) => ({ state, locale, model })),
      ),
    ),
  )(
    '$locale: $state without a fixed model ($model) has no ignored-model notice',
    async ({ state, locale, model }) => {
      const root = await product();
      const file = {
        ...settings,
        work: { design: 'codex' as const },
        model: model ? { design: model } : undefined,
      };
      if (state === 'damaged') {
        await fs.mkdir(join(root, 'plan'));
        await fs.writeFile(
          join(root, 'plan/agents.md'),
          '---\ndefault: claude\nlevel: damaged\n---\n',
        );
      } else if (state !== 'missing') await writeAgentsFile(root, file);
      for (const args of [
        ['init', '-qb', 'main'],
        ['config', 'user.email', 'person@example.test'],
        ['config', 'user.name', 'Person'],
        ['config', 'core.hooksPath', '.no-hooks'],
        ['add', '.'],
        ['commit', '--allow-empty', '-qm', 'main settings'],
        ['switch', '-qc', 'change/no-model'],
      ])
        execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
      await writeAgentsFile(root, {
        ...file,
        work: { design: state === 'takeover' ? 'codex' : 'claude' },
      });
      vi.spyOn(discovery, 'findAgents').mockResolvedValue(
        state === 'takeover'
          ? [
              { id: 'claude', state: 'ready' },
              { id: 'codex', state: 'missing' },
            ]
          : ready,
      );
      vi.stubEnv('LC_ALL', locale);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await who('design', { json: true });
      const result = JSON.parse(String(log.mock.calls[0]?.[0]));
      expect(result.ok).toBe(true);
      expect(result.choices.design).toMatchObject({ agent: 'claude', model: 'auto' });
      expect(result.choices.design).not.toHaveProperty('notice');
      log.mockClear();
      await who('design', {});
      const text = log.mock.calls.flat().join('\n');
      expect(text).not.toMatch(/belongs to|corresponde a|unavailable|no está disponible/);
      expect(text).toContain(locale === 'en' ? 'model:' : 'modelo:');
      expect(text.includes('Auto')).toBe(
        model === 'auto' && !['missing', 'damaged'].includes(state),
      );
    },
    30_000,
  );

  it('ignores a branch-only model while readable main uses Auto', () => {
    for (const model of [undefined, { coding: 'auto' }]) {
      const choice = agentFor(
        'coding',
        {
          ...chosenSettings,
          work: { coding: 'claude' },
          model,
          workingModel: { coding: 'branch-model' },
        },
        ready,
      );
      expect(choice.model).toBe('auto');
      expect(choice).not.toHaveProperty('notice');
    }
  });

  it.each(['en', 'es'])(
    "%s reports main's model owner when a branch reassigns the work",
    async (locale) => {
      const root = await product();
      await writeAgentsFile(root, {
        ...settings,
        work: { design: 'codex' },
        model: { design: 'gpt-6.1-sol' },
        effort: { design: 'high' },
      });
      for (const args of [
        ['init', '-qb', 'main'],
        ['config', 'user.email', 'person@example.test'],
        ['config', 'user.name', 'Person'],
        ['config', 'core.hooksPath', '.no-hooks'],
        ['add', '.'],
        ['commit', '-qm', 'main settings'],
        ['switch', '-qc', 'change/design-agent'],
      ])
        execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
      await writeAgentsFile(root, {
        ...settings,
        work: { design: 'claude' },
        model: { design: 'branch-model' },
      });
      vi.spyOn(discovery, 'findAgents').mockResolvedValue(ready);
      vi.stubEnv('LC_ALL', locale);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const notice =
        locale === 'en'
          ? 'The model you chose belongs to Codex, so Claude Code used its own default.'
          : 'El modelo que elegiste corresponde a Codex, por eso Claude Code usó su propio valor predeterminado.';
      await who('design', { json: true });
      expect(JSON.parse(String(log.mock.calls[0]?.[0])).choices.design).toMatchObject({
        agent: 'claude',
        model: 'auto',
        effort: 'high',
        notice,
      });
      log.mockClear();
      await who('design', {});
      expect(log.mock.calls.flat()).toContain(notice);
      expect(log.mock.calls.flat().join('\n')).not.toContain('gpt-6.1-sol');
    },
    30_000,
  );

  it('returns every choice or one work, including loop, with the same found agents', async () => {
    const root = await product();
    await writeAgentsFile(root, settings);
    const detect = async () => ready;
    const result = await whoResult(undefined, root, detect);
    expect(Object.keys(result.choices)).toEqual(WORK);
    expect(result.found).toEqual(ready);
    expect(result.configured).toBe(true);
    expect((await whoResult('coding', root, detect)).choices).toEqual({
      coding: agentFor('coding', settings, ready),
    });
    expect((await whoResult('loop', root, detect)).choices.loop?.agent).toBe('claude');
  });

  it('reports missing settings explicitly and uses template defaults', async () => {
    const result = await whoResult(undefined, await product(), async () => ready);
    expect(result.configured).toBe(false);
    expect(result.settings).toEqual({ default: 'claude', work: {}, level: 'guide' });
  });

  it('reads only product settings and Windows Codex config; never sign-in or environment files', async () => {
    const root = await product();
    await writeAgentsFile(root, settings);
    const privateBody = 'private-agents-body-never-on-the-wire';
    await fs.appendFile(join(root, 'plan', 'agents.md'), `\n${privateBody}\n`);
    const reads = vi.spyOn(await import('node:fs/promises'), 'readFile');
    const syncReads = vi.spyOn(await import('node:fs'), 'readFileSync');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    reads.mockClear();
    syncReads.mockClear();
    const detect = () => discovery.findAgents(fakeStart());
    const result = await whoResult(undefined, root, detect);
    expect(reads.mock.calls.map(([path]) => path)).toEqual([
      join(root, 'plan', 'agents.md'),
      ...(process.platform === 'win32' ? [join(codexHome, 'config.toml')] : []),
    ]);
    // Git's own ref and link files, read for main's verified commit, are neither.
    const gitFiles = /[\\/]\.git(?:[\\/]|$)/;
    const read = syncReads.mock.calls.map(([path]) => String(path));
    expect(read.filter((path) => !gitFiles.test(path))).toEqual([join(root, 'plan', 'agents.md')]);
    expect(JSON.stringify(result)).not.toContain(privateBody);
    expect(log).not.toHaveBeenCalled();
  });

  it('prints JSON with exit 0, and malformed settings with exit 2 before detection', async () => {
    await product();
    const detect = vi.spyOn(discovery, 'findAgents').mockResolvedValue(ready);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await who('coding', { json: true });
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      ok: true,
      configured: false,
    });
    expect(process.exitCode).toBe(0);
    await product('---\ndefault: secret-unknown-agent\n---\n');
    detect.mockClear();
    log.mockClear();
    await who(undefined, { json: true });
    expect(process.exitCode).toBe(2);
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ ok: false });
    expect(String(log.mock.calls[0]?.[0])).not.toContain('secret-unknown-agent');
    expect(detect).not.toHaveBeenCalled();
  });

  it('warns about validation and takeover in English and Spanish', async () => {
    const root = await product();
    await writeAgentsFile(root, settings);
    vi.spyOn(discovery, 'findAgents').mockResolvedValue([]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubEnv('LC_ALL', 'en_US.UTF-8');
    await who(undefined, {});
    expect(log.mock.calls.flat().join('\n')).toMatch(
      /took over from Codex[\s\S]*Warning: validation/,
    );
    log.mockClear();
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    await who(undefined, {});
    expect(log.mock.calls.flat().join('\n')).toMatch(/reemplazó a Codex[\s\S]*Aviso:/);
  });

  it('prints the missing-settings notice and discovery states without JSON', async () => {
    await product();
    vi.spyOn(discovery, 'findAgents').mockResolvedValue([
      ...ready,
      { id: 'opencode', state: 'signin' },
      { id: 'muse', state: 'missing' },
      { id: 'grok', state: 'soon' },
      { id: 'vibe', state: 'setup' },
    ]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubEnv('LC_ALL', 'en_US.UTF-8');
    await who('loop', {});
    const text = log.mock.calls.flat().join('\n');
    expect(text).toContain('No plan/agents.md');
    expect(text).toContain('claude: ready');
    expect(text).toContain('opencode: sign in');
    expect(text).toContain('muse: not installed');
    expect(text).toContain('grok: not supported yet');
    expect(text).toContain('vibe: needs setup');
  });

  it('registers a validated optional work argument and the read-only MCP tool', async () => {
    await product();
    vi.spyOn(discovery, 'findAgents').mockResolvedValue(ready);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command();
    addWhoCommand(program);
    await program.parseAsync(['who', 'loop', '--json'], { from: 'user' });
    expect(JSON.parse(String(log.mock.calls[0]?.[0])).choices.loop.agent).toBe('claude');
    const tool = COMMAND_TOOLS.agents_who;
    expect(tool?.readOnly).toBe(true);
    expect(tool?.args({})).toEqual(['who']);
    expect(tool?.args({ work: 'validation' })).toEqual(['who', 'validation']);
    expect(tool?.input.work?.safeParse('invalid').success).toBe(false);
    expect(tool?.input.work?.safeParse('loop').success).toBe(true);
  });
});
