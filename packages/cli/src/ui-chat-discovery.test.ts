import './test/without-studio-lock.ts';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { openCodeWildcard } from './commands/agents/patterns.ts';
import { OPENCODE_LIMITS, OPENCODE_NO_COMMIT } from './commands/ui/chat/opencode-config.ts';
import { holdFiles } from './commands/ui/chat/permissions.ts';
import { agentStart, resolveAgent } from './commands/ui/chat/process.ts';
import { buildArgs, buildEnv } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { initFixtureGit } from './test/fixture-git.ts';

const sandbox = resolve('.ape/sw1b1-discovery');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

async function desktop() {
  const base = await mkdtemp(join(sandbox, 'desktop-'));
  const root = join(base, 'product');
  const appdata = join(base, 'AppData', 'Roaming');
  const folder = join(appdata, 'Claude', 'claude-code');
  await mkdir(root);
  for (const version of ['2.1.9', '2.1.12', '2.1.99', 'not-a-version']) {
    const path = join(folder, version);
    await mkdir(path, { recursive: true });
    if (version !== '2.1.99') await writeFile(join(path, 'claude.exe'), '');
  }
  return { root, appdata, folder };
}

describe('Claude desktop CLI discovery', () => {
  it('finds the newest usable numeric version when PATH has no Claude', async () => {
    const { root, appdata, folder } = await desktop();
    expect(resolveAgent('claude', root, { PATH: '', APPDATA: appdata }, 'win32')).toBe(
      await realpath(join(folder, '2.1.12/claude.exe')),
    );
  });

  it('prefers PATH over the desktop CLI', async () => {
    const { root, appdata, folder } = await desktop();
    const path = join(folder, 'path');
    await mkdir(path);
    await writeFile(join(path, 'claude.exe'), '');
    expect(resolveAgent('claude', root, { PATH: path, APPDATA: appdata }, 'win32')).toBe(
      await realpath(join(path, 'claude.exe')),
    );
  });

  it('does not accept desktop binaries inside the product', async () => {
    const { appdata, folder } = await desktop();
    expect(resolveAgent('claude', folder, { PATH: '', APPDATA: appdata }, 'win32')).toBeNull();
  });

  it('ignores absent, relative and non-Windows desktop installations', async () => {
    const { root, appdata } = await desktop();
    for (const env of [{}, { APPDATA: 'relative' }, { APPDATA: join(root, 'missing') }])
      expect(resolveAgent('claude', root, env, 'win32')).toBeNull();
    expect(resolveAgent('claude', root, { APPDATA: appdata }, 'linux')).toBeNull();
  });

  it.each(['win32', 'darwin', 'linux'])(
    'explains installing a missing Claude CLI on %s',
    async (platform) => {
      const { root } = await desktop();
      vi.stubGlobal('process', Object.create(process, { platform: { value: platform } }));
      const start = vi.fn();
      const engine = new ChatEngine(root, {
        start,
        detect: async () => [{ id: 'claude', state: 'missing' }],
      });
      const chat = await engine.create({ work: 'loop', page: 'agents' });
      await engine.send(chat.id, 'Plan the app.');
      expect(
        engine
          .get(chat.id)
          ?.messages.filter((message) => !message.end)
          .at(-1)?.text,
      ).toContain(
        platform === 'win32'
          ? 'irm https://claude.ai/install.ps1 | iex'
          : 'curl -fsSL https://claude.ai/install.sh | bash',
      );
      expect(start).not.toHaveBeenCalled();
    },
  );
});

async function openCodeCli(folder: string) {
  const script = join(folder, 'opencode-arguments.cjs');
  await writeFile(
    script,
    'process.stdout.write(JSON.stringify({args:process.argv.slice(2),config:process.env.OPENCODE_CONFIG_CONTENT}))',
  );
  if (process.platform === 'win32') {
    await writeFile(join(folder, 'opencode.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
    return;
  }
  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
  await writeFile(
    join(folder, 'opencode'),
    `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(script)} "$@"\n`,
    { mode: 0o755 },
  );
}

describe('OpenCode turn overlays', () => {
  it.each(
    ([...WORK, 'loop'] as const).flatMap((work) =>
      [undefined, 'session-1'].flatMap((session) =>
        (work === 'planning' || work === 'loop' ? [true] : [false, true]).map(
          (contained) => [work, session, contained] as const,
        ),
      ),
    ),
  )('denies guarded edits: %s session=%s contained=%s', async (work, session, contained) => {
    const { root, folder } = await desktop();
    const settings =
      '{"permission":{"read":{"*":"allow","*.env":"deny","*.key":"deny","*.dump":"deny"}},"mcp":{"ape":{"enabled":true}}}';
    await writeFile(join(root, 'opencode.json'), settings);
    await openCodeCli(folder);
    const args = buildArgs('opencode', { work, session, folder: root, contained });
    expect(args).toEqual([
      'run',
      '--format',
      'json',
      ...(session ? ['--session', session] : []),
      ...(contained ? ['--auto'] : []),
    ]);
    const start = agentStart(root, { PATH: folder, SystemRoot: process.env.SystemRoot });
    const child = start(
      {
        program: 'pnpm',
        args: ['exec', 'opencode', ...args],
        json: true,
        env: buildEnv('opencode', { work, contained }),
      },
      root,
    );
    let output = '';
    child.stdout?.on('data', (chunk) => {
      output += chunk;
    });
    child.stdin?.end();
    const code = await new Promise((done, reject) => {
      child.once('error', reject);
      child.once('close', done);
    });
    expect(code).toBe(0);
    const result = JSON.parse(output);
    expect(result.args).toEqual(args);
    expect(JSON.parse(result.config ?? '{}')).toEqual({
      ...(contained ? { mcp: { ape: { enabled: false } } } : {}),
      permission: {
        // No level told counts as Autopilot: a design or planning turn makes no commit.
        bash: {
          ...OPENCODE_LIMITS.bash,
          ...(['coding', 'tests', 'fixes'].includes(work) ? {} : OPENCODE_NO_COMMIT),
        },
        read: { [openCodeWildcard('.ape/comments/')]: 'deny', ...OPENCODE_LIMITS.files },
        edit: {
          [openCodeWildcard('.ape/comments/')]: 'deny',
          [openCodeWildcard('plan/agents.md')]: 'deny',
          [openCodeWildcard('plan/places.json')]: 'deny',
          ...Object.fromEntries(holdFiles.map((path) => [openCodeWildcard(path), 'deny'])),
          [openCodeWildcard('prototype/versions/')]: 'deny',
          ...(['coding', 'tests', 'fixes'].includes(work)
            ? {}
            : { [openCodeWildcard('.ape/worktrees/')]: 'deny' }),
          ...OPENCODE_LIMITS.files,
        },
        webfetch: 'deny',
        ape_report_draft: 'deny',
        ape_report_send: 'deny',
      },
    });
    const edits = JSON.parse(result.config).permission.edit;
    const denied = (path: string) =>
      Object.keys(edits).some((pattern) =>
        new RegExp(
          `^${pattern
            .split('*')
            .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*')}$`,
        ).test(path),
      );
    for (const prefix of ['', `${root.replaceAll('\\', '/')}/`, 'apps/nested/']) {
      expect(denied(`${prefix}prototype/versions/C-001.json`)).toBe(true);
      expect(denied(`${prefix}.ape/worktrees/C-001/src/index.ts`)).toBe(
        !['coding', 'tests', 'fixes'].includes(work),
      );
    }
    expect(
      await (await import('node:fs/promises')).readFile(join(root, 'opencode.json'), 'utf8'),
    ).toBe(settings);
  });
});

describe.skipIf(process.platform !== 'win32')('Windows CLI shims', () => {
  it.each(
    (['claude', 'codex'] as const).flatMap((agent) =>
      ([...WORK, 'loop'] as const).flatMap((work) =>
        [undefined, 'session-1'].map((session) => [agent, work, session] as const),
      ),
    ),
  )(
    'passes %s %s session=%s permission arguments through cmd without broadening them',
    async (agent, work, session) => {
      const { root, folder } = await desktop();
      const script = join(folder, 'arguments.cjs');
      await writeFile(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');
      await writeFile(join(folder, `${agent}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
      const args = buildArgs(agent, { work, folder: root, session, contained: true });
      const start = agentStart(root, { PATH: folder, SystemRoot: process.env.SystemRoot });
      const child = start({ program: 'pnpm', args: ['exec', agent, ...args], json: true }, root);
      let output = '';
      child.stdout?.on('data', (chunk) => {
        output += chunk;
      });
      child.stdin?.end();
      const code = await new Promise((done, reject) => {
        child.once('error', reject);
        child.once('close', done);
      });
      expect(code).toBe(0);
      expect(JSON.parse(output)).toEqual(args);
    },
  );

  it('refuses arbitrary permissions and config text before starting a shell', async () => {
    const { root, folder } = await desktop();
    await writeFile(join(folder, 'claude.cmd'), '@echo off\r\n');
    const start = agentStart(root, { PATH: folder, SystemRoot: process.env.SystemRoot });
    for (const value of [
      'Bash(pnpm ape deploy:*)',
      'Bash(git push:*)',
      'Bash(git status:*) & whoami',
      'sandbox_workspace_write.network_access=true',
    ])
      expect(() =>
        start({ program: 'pnpm', args: ['exec', 'claude', value], json: true }, root),
      ).toThrow();
  });
});
