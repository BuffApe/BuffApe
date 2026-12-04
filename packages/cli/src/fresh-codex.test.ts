// A fresh Codex turn only where nothing in the product's own Codex settings could widen it (S3d):
// the studio's profile and its own MCP server pass; another server, a hook or a sandbox setting
// leaves Codex unsupported, and the selector and approver say so. Never a live agent.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runApprover } from './commands/prototype/approver.ts';
import { runSelector } from './commands/prototype/selector.ts';
import { codexWidens, freshCodexArgs, freshEnvironment } from './commands/ui/chat/fresh-codex.ts';
import { codexReady } from './test/fresh-fixture.ts';

const PROFILE = `# written by ape agents write
default_permissions = "ape"

[permissions.ape]
extends = ":workspace"

[permissions.ape.filesystem.":workspace_roots"]
"**/.env" = "deny"

[mcp_servers.ape]
command = "node"
args = ["node_modules/@buffcore/cli/bin/ape.mjs", "mcp"]
`;

let root: string;
beforeEach(() => {
  codexReady();
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'fresh-codex-')));
  mkdirSync(join(root, '.git'));
  mkdirSync(join(root, '.codex'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('runs in Codex’s read-only sandbox alone, with no folder trust and no profile override', () => {
  const args = freshCodexArgs({ folder: root });
  expect(args.join(' ')).toContain(
    'exec --ephemeral --ignore-user-config --ignore-rules -s read-only',
  );
  expect(args.some((arg) => /default_permissions|permission_profile|projects=/.test(arg))).toBe(
    false,
  );
});

it('accepts the studio’s own profile and MCP server, and refuses what could widen the turn', () => {
  writeFileSync(join(root, '.codex', 'config.toml'), PROFILE);
  expect(codexWidens(root)).toBeUndefined();
  for (const extra of [
    '\n[mcp_servers.other]\ncommand = "x"\n',
    '\n[mcp_servers.ape]\nenabled = true\n',
    'sandbox_mode = "danger-full-access"\n',
    '\n[hooks]\nPreToolUse = []\n',
  ]) {
    writeFileSync(
      join(root, '.codex', 'config.toml'),
      extra.startsWith('\n') ? PROFILE + extra : extra + PROFILE,
    );
    expect(codexWidens(root)).toBe(join(root, '.codex', 'config.toml'));
  }
  writeFileSync(join(root, '.codex', 'config.toml'), PROFILE);
  writeFileSync(join(root, '.codex', 'hooks.json'), '{}');
  expect(codexWidens(root)).toBe(join(root, '.codex', 'hooks.json'));
});

it('gives the selector and the approver no Codex turn where the settings could widen it', async () => {
  writeFileSync(join(root, '.codex', 'config.toml'), `${PROFILE}\n[mcp_servers.other]\n`);
  const start = vi.fn();
  const settings = { default: 'codex', work: {} } as never;
  const input = { change: 'C-001', version: 2, report: 'r', diff: '', critique: '' };
  expect(await runApprover(input, { root, start, settings, env: {} })).toEqual({
    state: 'agent',
    agent: 'codex',
  });
  const floor = ['neutral.light.en'];
  const picks = { base: 'a', diff: '', scenes: [], floor, looks: floor, misses: [] };
  expect(await runSelector(root, picks, { start, settings, env: {} })).toMatchObject({
    skipped: 'agent-unsupported',
    agent: 'codex',
  });
  expect(start).not.toHaveBeenCalled();
});

it('refuses a multi-line string and a .codex/agents folder', () => {
  writeFileSync(join(root, '.codex', 'config.toml'), `${PROFILE}# """\n`);
  expect(codexWidens(root)).toBe(join(root, '.codex', 'config.toml'));
  writeFileSync(join(root, '.codex', 'config.toml'), PROFILE);
  mkdirSync(join(root, '.codex', 'agents'));
  expect(codexWidens(root)).toBe(join(root, '.codex', 'agents'));
});

it('turns apps, plugins and hooks off, and asks for the elevated sandbox on Windows', () => {
  const args = freshCodexArgs({ folder: root }).join(' ');
  expect(args).toContain('--disable apps --disable plugins --disable hooks');
  expect(args.includes('windows.sandbox="elevated"')).toBe(process.platform === 'win32');
});

it.runIf(process.platform === 'win32')(
  'offers no Codex turn on Windows until its elevated sandbox is set up, and says so',
  async () => {
    const home = mkdtempSync(join(tmpdir(), 'codex-home-'));
    vi.stubEnv('CODEX_HOME', home);
    const start = vi.fn();
    const settings = { default: 'codex', work: {} } as never;
    const input = { change: 'C-001', version: 2, report: 'r', diff: '', critique: '' };
    expect(await runApprover(input, { root, start, settings, env: {} })).toEqual({
      state: 'codex-sandbox',
      agent: 'codex',
    });
    const floor = ['neutral.light.en'];
    const picks = { base: 'a', diff: '', scenes: [], floor, looks: floor, misses: [] };
    expect(await runSelector(root, picks, { start, settings, env: {} })).toMatchObject({
      skipped: 'codex-sandbox',
    });
    expect(start).not.toHaveBeenCalled();
    rmSync(home, { recursive: true, force: true });
  },
);

it('strips the building turn’s variables by prefix and keeps the named allowlist', () => {
  const env = freshEnvironment({
    HOME: '/h',
    CODEX_HOME: '/c',
    CODEX_THREAD_ID: 't',
    CODEX_ANYTHING_NEW: 'x',
    CLAUDECODE: '1',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    CLAUDE_CODE_OAUTH_TOKEN: 'sign-in',
    NODE_EXTRA_CA_CERTS: '/ca.pem',
  });
  expect(Object.keys(env).sort()).toEqual(
    ['CLAUDE_CODE_OAUTH_TOKEN', 'CODEX_HOME', 'HOME', 'NODE_EXTRA_CA_CERTS'].sort(),
  );
});

it('turns off the browser, computer use, remote plugins and skill MCP installs', () => {
  const args = freshCodexArgs({ folder: root }).join(' ');
  for (const feature of [
    'browser_use',
    'browser_use_external',
    'computer_use',
    'in_app_browser',
    'remote_plugin',
    'skill_mcp_dependency_install',
  ])
    expect(args).toContain(`--disable ${feature} `);
});

it('refuses a repository with .agents/skills, whose skills may declare MCP servers', () => {
  mkdirSync(join(root, '.agents', 'skills'), { recursive: true });
  expect(codexWidens(root)).toBe(join(root, '.agents', 'skills'));
});
