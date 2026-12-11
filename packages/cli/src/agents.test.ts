// The limits for coding agents: the list's patterns, the files ape writes from it,
// what the container covers, and the merge's hold, against a real git repository.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AgentLimits } from '@buffcore/config';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { composeFile } from './commands/agents/container.ts';
import { agentFiles, printJson, protectedPaths, WRITTEN } from './commands/agents/files.ts';
import { fallen } from './commands/agents/floors.ts';
import { heldPaths, heldReport } from './commands/agents/held.ts';
import { agentsCheck, agentsHeld, agentsRun, agentsWrite } from './commands/agents/index.ts';
import {
  claudeRule,
  codexGlob,
  isHidden,
  matches,
  openCodeWildcard,
} from './commands/agents/patterns.ts';
import { masks, masksFile } from './commands/agents/run.ts';

const here = dirname(fileURLToPath(import.meta.url));
const workspace = join(here, '..', '..', '..');
const template = join(here, '..', 'templates', 'product');

const MCP_PATHS = [
  '.gemini/settings.json',
  '.agents/mcp_config.json',
  '.cursor/mcp.json',
  '.kiro/settings/mcp.json',
];
const list: AgentLimits = {
  hidden: ['.env', '.env.*', '!.env.example', '.secrets/', '*.pem'],
  protected: ['/package.json', '/.github/'],
  owners: ['@founder'],
};

const config = (agents: AgentLimits) =>
  `export default ${JSON.stringify({ name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [], agents })};\n`;

function installMergeHook(repo: string) {
  const hook = readFileSync(join(template, '.githooks', 'pre-merge-commit'), 'utf8');
  // Run the product's actual hook with the source CLI and no install in the fixture.
  const quoted = (path: string) => `'${path.replaceAll('\\', '/')}'`;
  const tsx = join(workspace, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const ape = [process.execPath, tsx, join(here, 'main.ts')].map(quoted).join(' ');
  const path = join(repo, '.githooks', 'pre-merge-commit');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, hook.replace('pnpm exec ape', ape));
  chmodSync(path, 0o755);
}

describe("the list's patterns", () => {
  it('match as gitignore does: a name at any depth, a path with / only there, a folder whole', () => {
    expect(matches('.env', '.env')).toBe(true);
    expect(matches('.env', 'apps/api/.env')).toBe(true);
    expect(matches('.env', '.env.example')).toBe(false);
    expect(matches('.env.*', 'apps/api/.env.production')).toBe(true);
    expect(matches('/package.json', 'package.json')).toBe(true);
    expect(matches('/package.json', 'apps/api/package.json')).toBe(false);
    expect(matches('vitest.config.ts', 'packages/db/vitest.config.ts')).toBe(true);
    expect(matches('.secrets/', '.secrets/deploy/approval.key')).toBe(true);
    expect(
      matches('/packages/cli/src/commands/check*.ts', 'packages/cli/src/commands/check-public.ts'),
    ).toBe(true);
    expect(matches('**/fixtures/*.key', 'a/b/fixtures/x.key')).toBe(true);
    expect(matches('*.pem', 'a.pem.txt')).toBe(false);
  });

  it('hide by the last pattern that matches, so ! keeps one readable', () => {
    expect(isHidden(list.hidden, '.env.production')).toBe(true);
    expect(isHidden(list.hidden, '.env.example')).toBe(false);
    expect(isHidden(list.hidden, 'apps/api/.env.example')).toBe(false);
    expect(isHidden(list.hidden, 'src/env.ts')).toBe(false);
  });

  it("become each agent's own syntax", () => {
    expect(['.env', '.secrets/', '/apps/api/.env', '!.env.example'].map(claudeRule)).toEqual([
      'Read(.env)',
      'Read(.secrets/**)',
      'Read(/apps/api/.env)',
      'Read(!.env.example)',
    ]);
    expect(['.env', '.secrets/', '/apps/api/.env', '!.env.example'].map(codexGlob)).toEqual([
      '**/.env',
      '**/.secrets/**',
      'apps/api/.env',
      null,
    ]);
    expect(['.env', '.secrets/', '/apps/api/.env'].map(openCodeWildcard)).toEqual([
      '*.env',
      '*.secrets/*',
      '*apps/api/.env',
    ]);
  });
});

describe('the files ape writes', () => {
  const files = agentFiles(list, {
    config: 'apps/playground/buffcore.config.ts',
    pnpm: '9.15.4',
    read: (path) => (path === '.claude/settings.json' ? '{ "hooks": { "Stop": [] } }' : undefined),
  });

  it("keeps a settings file's other keys and writes each agent's rules", () => {
    const claude = JSON.parse(files['.claude/settings.json'] as string);
    expect(claude.hooks).toEqual({ Stop: [] });
    expect(claude.permissions.deny).toEqual([
      'Read(.env)',
      'Read(.env.*)',
      'Read(!.env.example)',
      'Read(.secrets/**)',
      'Read(*.pem)',
    ]);
    const openCode = JSON.parse(files['opencode.json'] as string);
    expect(openCode.$schema).toBe('https://opencode.ai/config.json');
    // The last match wins in OpenCode: the exception comes after what it carves out of.
    expect(Object.entries(openCode.permission.read)).toEqual([
      ['*', 'allow'],
      ['*.env', 'deny'],
      ['*.env.*', 'deny'],
      ['*.env.example', 'allow'],
      ['*.secrets/*', 'deny'],
      ['**.pem', 'deny'],
    ]);
    expect(files['.codex/config.toml']).toContain('default_permissions = "ape"');
    expect(files['.codex/config.toml']).toContain('"**/.secrets/**" = "deny"');
  });

  it("gives Codex and OpenCode Claude Code's MCP servers (.mcp.json), so all three find ape mcp", () => {
    const mcp =
      '{ "mcpServers": { "ape": { "command": "node", "args": ["bin/ape.mjs", "mcp"] } } }';
    const withServers = agentFiles(list, {
      config: 'buffcore.config.ts',
      pnpm: '9.15.4',
      read: (path) => (path === '.mcp.json' ? mcp : undefined),
    });
    expect(JSON.parse(withServers['opencode.json'] as string).mcp).toEqual({
      ape: { type: 'local', command: ['node', 'bin/ape.mjs', 'mcp'] },
    });
    expect(withServers['.codex/config.toml']).toMatch(
      /\n\[mcp_servers\.ape\]\ncommand = "node"\nargs = \["bin\/ape\.mjs", "mcp"\]\n$/,
    );
    expect(JSON.parse(files['opencode.json'] as string).mcp).toBeUndefined();
    expect(files['.codex/config.toml']).not.toContain('mcp_servers');
  });

  it("gives Gemini CLI, Antigravity, Cursor and Kiro the same ape server, in each one's own file", () => {
    const mcp =
      '{ "mcpServers": { "ape": { "command": "node", "args": ["bin/ape.mjs", "mcp"] } } }';
    const withServers = agentFiles(list, {
      config: 'buffcore.config.ts',
      pnpm: '9.15.4',
      read: (path) =>
        path === '.mcp.json'
          ? mcp
          : path === '.gemini/settings.json'
            ? '{ "theme": "x" }'
            : undefined,
    });
    const ape = { command: 'node', args: ['bin/ape.mjs', 'mcp'] };
    const servers = (path: string) => JSON.parse(withServers[path] as string).mcpServers;
    expect(servers('.gemini/settings.json')).toEqual({ ape });
    expect(JSON.parse(withServers['.gemini/settings.json'] as string).theme).toBe('x');
    expect(servers('.agents/mcp_config.json')).toEqual({ ape });
    expect(servers('.kiro/settings/mcp.json')).toEqual({ ape });
    expect(servers('.cursor/mcp.json')).toEqual({ ape: { type: 'stdio', ...ape } });
    for (const path of MCP_PATHS) expect(WRITTEN).toContain(path);
  });

  it('names the owners of every protected path, the list and its files among them', () => {
    const owners = files['.github/CODEOWNERS'] as string;
    expect(owners).toContain('\n/package.json @founder\n');
    expect(owners).toContain('\n/apps/playground/buffcore.config.ts @founder\n');
    for (const path of WRITTEN) expect(owners).toContain(`\n/${path} @founder\n`);
  });

  it('mounts the repository and nothing else, on a network whose only way out is the proxy', () => {
    const compose = composeFile();
    const mounts = [...compose.matchAll(/^ {6}- (\S+)$/gm)].map((m) => m[1]);
    expect(mounts).toEqual(['../..:/work', 'home:/home/node', './proxy.mjs:/proxy.mjs:ro']);
    expect(compose).toContain('    networks: [inside]\n    depends_on: [proxy]');
    expect(compose).toMatch(/inside:\n {4}internal: true/);
    expect(files['infra/agent/Dockerfile']).toMatch(/^FROM node:24\.20\.0@sha256:[0-9a-f]{64}$/m);
    expect(files['infra/agent/Dockerfile']).toContain('@anthropic-ai/claude-code@2.1.293');
  });

  it('prints JSON and the proxy as Biome does, so pnpm lint passes on them', () => {
    expect(printJson({ a: ['x', 'y'], b: {} })).toBe('{\n  "a": ["x", "y"],\n  "b": {}\n}');
    const biome = createRequire(import.meta.url).resolve('@biomejs/biome/bin/biome');
    for (const path of ['.claude/settings.json', 'opencode.json', 'infra/agent/proxy.mjs']) {
      const text = files[path] as string;
      const format = spawnSync(process.execPath, [biome, 'format', `--stdin-file-path=${path}`], {
        cwd: workspace,
        input: text,
        encoding: 'utf8',
      });
      expect(format.stdout, path).toBe(text);
    }
  }, 60_000);

  it("are in a new product as its list says (the template's own files)", async () => {
    const config = (await import(pathToFileURL(join(template, 'buffcore.config.ts')).href)).default;
    const read = (path: string) => {
      try {
        return readFileSync(join(template, path), 'utf8');
      } catch {
        return undefined;
      }
    };
    const pnpm = JSON.parse(read('package.json') as string).packageManager.replace('pnpm@', '');
    const expected = agentFiles(config.agents, { config: 'buffcore.config.ts', pnpm, read });
    for (const [path, text] of Object.entries(expected)) expect(read(path), path).toBe(text);
    expect(JSON.parse(read('package.json') as string).scripts.lint).toBe(
      'biome check . && ape lint',
    );
    expect(read('.githooks/pre-merge-commit')).toContain('pnpm exec ape agents held ||');
  });
});

describe('Codex example settings', () => {
  const hidden = [
    '.env',
    '.env.*',
    '.secrets/',
    '*.pem',
    '*.key',
    '*.p12',
    '*.pfx',
    'id_rsa',
    'id_ed25519',
    '*.dump',
    '*.db',
    '*.sqlite',
    '/private/.env.example',
  ];
  // Node's matcher skips dot entries under **. Codex's globset uses literal separators only.
  const includeDotEntries = (path: string) => path.replace(/(^|\/)\./g, '$1~');
  const canRead = (...rules: string[]) => {
    const settings = agentFiles(
      { ...list, hidden: [...hidden, ...rules] },
      { config: 'buffcore.config.ts', pnpm: '9.15.4', read: () => undefined },
    )['.codex/config.toml'] as string;
    const denies = [...settings.matchAll(/^(".*") = "deny"$/gm)].map(([_, glob]) =>
      includeDotEntries(JSON.parse(glob as string) as string),
    );
    return (file: string) => {
      const parts = includeDotEntries(file).split('/');
      return parts.every((_, index) => {
        const path = parts.slice(0, index + 1).join('/');
        return !denies.some((glob) => matchesGlob(path, glob));
      });
    };
  };

  it.each([
    { rule: '!.env.example', wildcard: false },
    { rule: '!*.example', wildcard: true },
  ])('denies the original example settings under $rule', ({ rule, wildcard }) => {
    const readable = canRead(rule);
    for (const prefix of ['', 'apps/api/', '.ape/nested/']) {
      expect(readable(`${prefix}settings.example`)).toBe(!wildcard);
      for (const file of [
        '.env',
        '.env.',
        '.env.example',
        '.env.production.example',
        '.env.local',
        '.env.production',
        '.env.ex',
        '.env.example.old',
        '.env.preexample',
        '.env.secret.key',
        '.env.production/settings.txt',
        '.env.example/settings.txt',
        '.env.production.example/settings.txt',
        '.secrets/.env.example',
        '.secrets/deploy/approval',
        'private.pem',
        'private.key',
        'credential.p12',
        'credential.pfx',
        'id_rsa',
        'id_ed25519',
        'data.dump',
        'data.db',
        'data.sqlite',
      ]) {
        expect(readable(`${prefix}${file}`), `${prefix}${file}`).toBe(false);
      }
    }
    expect(readable('private/.env.example')).toBe(false);
  });

  it('keeps the whole .env family denied without a later declared exception', () => {
    for (const rules of [[], ['!*.example', '.env.*'], ['!.env.*']]) {
      expect(canRead(...rules)('.env.example')).toBe(false);
    }
  });
});

describe("the container's covers", () => {
  it('cover each hidden folder once, as a whole, and each hidden file outside one', () => {
    const files = [
      '.env',
      '.env.example',
      'apps/api/.env.local',
      '.secrets/a',
      '.secrets/deploy/approval.key',
      'certs/server.pem',
      'src/app.ts',
    ];
    const cover = masks(list.hidden, files);
    expect(cover).toEqual({
      folders: ['.secrets'],
      files: ['.env', 'apps/api/.env.local', 'certs/server.pem'],
    });
    const yaml = masksFile(cover);
    expect(yaml).toContain(
      'source: /dev/null\n        target: /work/.env\n        read_only: true',
    );
    expect(yaml).toContain('- type: tmpfs\n        target: /work/.secrets');
  });
});

describe('ape agents, in a repository', () => {
  const repo = mkdtempSync(join(tmpdir(), 'ape-agents-'));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  it('writes the files, finds them in step, and refuses to run while they are uncommitted', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'dev@example.test');
    git('config', 'user.name', 'Dev');
    write('package.json', '{ "packageManager": "pnpm@9.15.4" }\n');
    write('pnpm-lock.yaml', '');
    write('buffcore.config.ts', config(list));
    write('src/app.ts', '');
    await agentsWrite(repo);
    await agentsCheck(repo);
    await expect(agentsRun([], repo)).rejects.toThrow(/changed since the last commit/);
    write('opencode.json', '{}\n');
    await expect(agentsCheck(repo)).rejects.toThrow(/opencode\.json\. Run pnpm ape agents write/);
    await expect(agentsRun([], repo)).rejects.toThrow(/opencode\.json differ from the list/);
    await agentsWrite(repo);
    write('.mcp.json', '{ "mcpServers": { "ape": { "command": "node", "args": ["mcp"] } } }\n');
    await expect(agentsCheck(repo)).rejects.toThrow(/\.cursor\/mcp\.json/);
    await agentsWrite(repo);
    for (const path of MCP_PATHS) expect(readFileSync(join(repo, path), 'utf8')).toContain('"ape"');
    write('.kiro/settings/mcp.json', '{}\n');
    await expect(agentsCheck(repo)).rejects.toThrow(/\.kiro\/settings\/mcp\.json/);
    rmSync(join(repo, '.gemini', 'settings.json'));
    await expect(agentsCheck(repo)).rejects.toThrow(/\.gemini\/settings\.json/);
    await agentsWrite(repo);
    await agentsCheck(repo);
    git('add', '-A');
    git('commit', '-q', '-m', 'start');
  }, 30_000);

  it('holds a change to a protected path for a person, and lets the rest through', async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    git('switch', '-q', '-c', 'agent');
    write('src/app.ts', 'export {};\n');
    git('commit', '-q', '-am', 'feat: app');
    await agentsHeld('main', repo);
    expect(process.exitCode ?? 0).toBe(0);
    expect(said).toHaveBeenLastCalledWith(
      'No protected path changed and no coverage floor fell: nothing to hold.',
    );
    write('infra/agent/compose.yml', 'services: {}\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'chore: the container');
    await agentsHeld('main', repo);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    expect(said.mock.lastCall?.[0]).toContain('protected paths');
    expect(said.mock.lastCall?.[0]).toContain('  infra/agent/compose.yml\n');
  }, 30_000);

  it('runs as the pre-merge-commit hook: a merge commit that touches one stops', () => {
    installMergeHook(repo);
    git('config', 'core.hooksPath', '.githooks');
    git('switch', '-q', 'main');
    const merge = spawnSync('git', ['merge', '--no-ff', '-q', '-m', 'merge agent', 'agent'], {
      cwd: repo,
      encoding: 'utf8',
    });
    expect(merge.status).toBe(1);
    expect(merge.stdout + merge.stderr).toContain('Held for a person');
    git('merge', '--abort');
    // A person approved: the merge goes through past the hook.
    git('merge', '--no-ff', '--no-verify', '-q', '-m', 'approved', 'agent');
    expect(git('log', '-1', '--format=%s')).toBe('approved\n');
  }, 60_000);

  it('lets a merge that raises a coverage floor through, and holds one that lowers it', () => {
    const floors = (lines: number) =>
      `export default { test: { coverage: coverage({ lines: ${lines}, branches: 70, functions: 80, statements: 80 }) } };\n`;
    const merge = (branch: string) =>
      spawnSync('git', ['merge', '--no-ff', '-q', '-m', `merge ${branch}`, branch], {
        cwd: repo,
        encoding: 'utf8',
      });
    write('packages/db/vitest.config.ts', floors(80));
    git('add', '-A');
    git('commit', '-q', '-m', 'test: floors');
    git('switch', '-q', '-c', 'raise');
    write('packages/db/vitest.config.ts', floors(85));
    git('commit', '-q', '-am', 'test: raise a floor');
    git('switch', '-q', 'main');
    expect(merge('raise').status).toBe(0);
    git('switch', '-q', '-c', 'lower');
    write('packages/db/vitest.config.ts', floors(75));
    git('commit', '-q', '-am', 'test: lower a floor');
    git('switch', '-q', 'main');
    const held = merge('lower');
    expect(held.status).toBe(1);
    expect(held.stdout + held.stderr).toContain('packages/db/vitest.config.ts: lines 85 → 75');
    git('merge', '--abort');
  }, 60_000);
});

describe('the protected-path hook compares the staged merge with main', { timeout: 60_000 }, () => {
  let repo: string;
  const run = (...args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  const git = (...args: string[]) => {
    const result = run(...args);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-qm', message);
  };
  const merge = (...refs: string[]) => {
    const { status, stdout, stderr } = run('merge', '--no-ff', '-m', 'merge fixture', ...refs);
    return { status, report: stdout + stderr };
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'ape-agents-merge-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'dev@example.test');
    git('config', 'user.name', 'Dev');
    git('config', 'commit.gpgSign', 'false');
    git('config', 'core.autocrlf', 'false');
    git('config', 'core.hooksPath', '.githooks');
    write('.gitignore', '/.githooks/\n');
    write('package.json', '{ "packageManager": "pnpm@9.15.4" }\n');
    write('pnpm-lock.yaml', '');
    write('buffcore.config.ts', config(list));
    write('.github/approved.txt', 'base\n');
    write('plain.txt', 'plain\n');
    commit('base');
    git('branch', 'change');
    installMergeHook(repo);
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  const advanceMain = () => {
    write('.github/approved.txt', 'approved on main\n');
    commit('advance main');
  };

  it("catches up a branch after main's approved change to a protected path", () => {
    advanceMain();
    git('switch', '-q', 'change');
    write('feature.txt', 'feature\n');
    commit('feature');
    const result = merge('main');
    expect(result.report).toContain('nothing to hold');
    expect(result.status).toBe(0);
    expect(git('rev-parse', 'HEAD^2')).toBe(git('rev-parse', 'refs/heads/main'));
  });

  it("lets a catch-up keep the branch's own protected change: it is judged at the merge into main", () => {
    advanceMain();
    git('switch', '-q', 'change');
    write('.github/branch.txt', 'changed by branch\n');
    commit('branch change');
    const result = merge('main');
    expect(result.status).toBe(0);
    expect(result.report).toContain('nothing to hold');
  });

  it.each([
    { ref: 'stale', held: true },
    { ref: 'direct incoming', held: false },
    { ref: 'symbolic', held: true },
  ])('checks a protected revert into trunk with $ref main', ({ ref, held }) => {
    git('switch', '-q', '-c', 'trunk');
    write('.github/approved.txt', 'approved on trunk\n');
    commit('advance trunk');
    git('switch', '-q', '-c', 'revert');
    write('.github/approved.txt', 'base\n');
    commit('revert the protected change');
    if (ref === 'direct incoming') git('branch', '-f', 'main', 'revert');
    if (ref === 'symbolic') git('symbolic-ref', 'refs/heads/main', 'refs/heads/revert');
    git('switch', '-q', 'trunk');

    const result = merge('revert');
    expect(result.report).toContain(held ? '  .github/approved.txt\n' : 'nothing to hold');
    expect(result.status).toBe(held ? 1 : 0);
  });

  it('holds only the protected paths the branch adds when main is the receiving branch', () => {
    advanceMain();
    git('switch', '-q', 'change');
    write('.github/branch.txt', 'changed by branch\n');
    commit('branch change');
    git('switch', '-q', 'main');
    const result = merge('change');
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/branch.txt\n');
    expect(result.report).not.toContain('  .github/approved.txt\n');
  });

  it.each(['remote only', 'lookalike branch', 'lookalike tag'])(
    'holds a merge with no local main (%s)',
    async (reference) => {
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      git('branch', '-m', 'trunk');
      git('switch', '-q', 'change');
      write('.github/approved.txt', 'changed by branch\n');
      commit('feature');
      if (reference === 'lookalike branch') git('branch', 'refs/heads/main');
      if (reference === 'lookalike tag') git('tag', '--no-sign', 'refs/heads/main');
      git('switch', '-q', 'trunk');
      const result = merge('change');
      expect(result.status).toBe(1);
      expect(result.report).toContain('  .github/approved.txt\n');
      await expect(agentsHeld('main', repo)).rejects.toThrow('could not resolve main');
      await expect(agentsHeld('refs/heads/main', repo)).rejects.toThrow('could not resolve main');
    },
  );

  it('lets an ordinary merge through without a local main when protected paths match HEAD', () => {
    git('branch', '-m', 'trunk');
    git('switch', '-q', 'change');
    write('feature.txt', 'feature\n');
    commit('feature');
    git('switch', '-q', 'trunk');
    const result = merge('change');
    expect(result.report).toContain('nothing to hold');
    expect(result.status).toBe(0);
  });

  it('asks for merge state when run with no base outside a merge', async () => {
    await expect(agentsHeld(undefined, repo)).rejects.toThrow(
      'Git did not provide its incoming heads',
    );
  });

  it('holds an unrelated merge even when main is one of its parents', () => {
    git('switch', '--orphan', 'unrelated');
    write('feature.txt', 'feature\n');
    commit('independent root');
    git('switch', '-q', 'main');
    const result = merge('--allow-unrelated-histories', 'unrelated');
    expect(result.status).toBe(1);
    expect(result.report).toContain(
      'Cannot check the merge: the merge parents have no common history',
    );
  });

  it('uses main as the baseline when an octopus merge brings its tip in', () => {
    advanceMain();
    git('switch', '-q', 'change');
    write('feature.txt', 'feature\n');
    commit('feature');
    git('switch', '-q', '-c', 'extra', 'main^');
    write('extra.txt', 'another feature\n');
    commit('extra feature');
    git('switch', '-q', 'change');
    const result = merge('main', 'extra');
    expect(result.report).toContain('nothing to hold');
    expect(result.status).toBe(0);
  });

  it('compares an octopus merge with HEAD when main is outside the incoming heads', () => {
    git('branch', 'extra');
    git('rm', '-q', '.github/approved.txt');
    commit('main removes an approved file');
    git('switch', '-q', '-c', 'ahead');
    write('ahead.txt', 'ahead of main\n');
    commit('ahead of main');
    git('switch', '-q', 'change');
    write('change.txt', 'another head\n');
    commit('change');
    git('switch', '-q', 'extra');
    write('extra.txt', 'another head\n');
    commit('extra');
    git('switch', '-q', 'main');
    const result = merge('--ff', 'change', 'ahead', 'extra');
    expect(result.report).toContain('nothing to hold');
    expect(result.status).toBe(0);
    expect(git('diff', '--name-only', 'HEAD^1', 'HEAD')).toContain('.github/approved.txt');
  });

  it.each([
    { from: '.github/approved.txt', to: 'moved.txt', held: ['.github/approved.txt'] },
    {
      from: '.github/approved.txt',
      to: '.github/moved.txt',
      held: ['.github/approved.txt', '.github/moved.txt'],
    },
  ])('holds the protected endpoints when the branch renames $from to $to', ({ from, to, held }) => {
    git('config', 'diff.renames', 'true');
    write('unrelated.txt', 'new on main\n');
    commit('advance main');
    git('switch', '-q', 'change');
    git('mv', from, to);
    commit('rename');
    git('switch', '-q', 'main');
    const result = merge('change');
    expect(result.status).toBe(1);
    for (const path of held) expect(result.report).toContain(`  ${path}\n`);
  });
});

describe('ape agents, without a list', () => {
  it('says nothing is protected, and the other commands ask for one', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'ape-agents-none-'));
    writeFileSync(join(repo, 'package.json'), '{ "packageManager": "pnpm@9.15.4" }\n');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    writeFileSync(
      join(repo, 'buffcore.config.ts'),
      "export default { name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [] };\n",
    );
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    await agentsHeld(undefined, repo);
    expect(said).toHaveBeenLastCalledWith(
      'buffcore.config.ts has no agents list: no path is protected.',
    );
    await expect(agentsCheck(repo)).rejects.toThrow(/no agents list/);
    await expect(agentsWrite(repo)).rejects.toThrow(/no agents list/);
    await expect(agentsRun([], repo)).rejects.toThrow(/no agents list/);
    rmSync(repo, { recursive: true, force: true });
  });
});

describe('the hold', () => {
  it('counts the list itself and the files ape writes as protected', () => {
    const paths = protectedPaths(list, 'buffcore.config.ts');
    expect(heldPaths(paths, ['buffcore.config.ts', '.codex/config.toml', 'src/a.ts'])).toEqual([
      'buffcore.config.ts',
      '.codex/config.toml',
    ]);
    expect(heldReport(['package.json'])).toContain('they merge it themselves');
  });

  it('finds the floors that fall or go, and lets those that rise or stay pass', () => {
    const before = 'coverage({ lines: 77, branches: 69, functions: 77, statements: 77 })';
    expect(fallen(before, before)).toEqual([]);
    expect(fallen(before, before.replace('lines: 77', 'lines: 90'))).toEqual([]);
    expect(fallen(before, before.replace('branches: 69', 'branches: 68.5'))).toEqual([
      'branches 69 → 68.5',
    ]);
    expect(fallen(before, 'coverage({ lines: 77, branches: 69, functions: 77 })')).toEqual([
      'statements removed',
    ]);
    expect(fallen('', before)).toEqual([]);
    expect(heldReport([], ['a/vitest.config.ts: lines 77 → 70'])).toContain(
      'lowers coverage floors',
    );
  });
});
