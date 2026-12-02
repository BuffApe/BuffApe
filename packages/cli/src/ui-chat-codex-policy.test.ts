import './test/without-studio-lock.ts';
import * as childProcess from 'node:child_process';
import { type ChildProcessWithoutNullStreams, execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { codexFilesystem, codexTrust } from './commands/ui/chat/codex-permissions.ts';
import { requireCodingApproval } from './commands/ui/chat/coding-approval.ts';
import { buildArgs, t } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { initFixtureGit } from './test/fixture-git.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof childProcess>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof fs>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});
vi.mock('./commands/ui/chat/coding-approval.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/chat/coding-approval.ts')>();
  return { ...actual, requireCodingApproval: vi.fn(actual.requireCodingApproval) };
});

const sandbox = resolve('.ape/sw1b1-codex-policy');
const windows = process.platform === 'win32';
const globBound = 'permissions.ape.filesystem.glob_scan_max_depth=16384';
const paths = [
  'package.json',
  'package.yaml',
  'package.json5',
  '.pnpmfile.cjs',
  'pnpm-workspace.yaml',
  '.npmrc',
  'buffcore.config.ts',
  'node_modules',
  '.claude',
  '.codex',
  '.githooks',
  '.github',
  '.ape/chats',
  '.mcp.json',
  'apps/api/package.json',
  'apps/api/node_modules',
];
let root: string;
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  root = realpathSync.native(await mkdtemp(join(sandbox, 'product-')));
  initFixtureGit(root);
  await mkdir(join(root, 'apps/api'), { recursive: true });
  await writeFile(join(root, 'apps/api/package.json'), '{}');
  await mkdir(join(root, 'apps/api/node_modules'));
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each([...WORK, 'loop'] as const)('pins exact filesystem arguments for %s', (work) => {
  const planning = work === 'planning' || work === 'loop';
  const reads = work === 'design' || work === 'validation' ? paths : [];
  const entries = [
    ...[...reads]
      .sort()
      .map((path) => `${JSON.stringify(join(realpathSync.native(root), path))}="read"`),
    ...(windows ? ['":workspace_roots"={"**/.env.*"="deny","**/*.example"="deny"}'] : []),
    `${JSON.stringify(join(realpathSync.native(root), '.ape/comments'))}="deny"`,
    `${JSON.stringify(join(realpathSync.native(root), 'plan/agents.md'))}="read"`,
    `${JSON.stringify(join(realpathSync.native(root), 'plan/places.json'))}="read"`,
    `${JSON.stringify(join(realpathSync.native(root), 'prototype/versions'))}="read"`,
    ...(reads.length
      ? [`${JSON.stringify(join(realpathSync.native(root), '.ape/worktrees'))}="read"`]
      : []),
    `${JSON.stringify(join(root, '.git', 'ape-autopilot-merge-hold'))}="deny"`,
    `${JSON.stringify(join(root, '.git', 'ape-autopilot-merge-hold.lock'))}="deny"`,
  ];
  const rules = [`permissions.ape.filesystem={${entries.join(',')}}`];
  expect(codexFilesystem(work, root)).toEqual(rules);
  for (const session of [undefined, 's-1']) {
    if (planning) {
      expect(() => buildArgs('codex', { work, folder: root, session })).toThrow(
        "Codex can't take planning turns here yet; Claude Code can.",
      );
      continue;
    }
    const args = buildArgs('codex', { work, folder: root, session });
    expect(args.slice(0, 2)).toEqual(['exec', '--ignore-rules']);
    expect(args.filter((arg) => arg === '--ignore-rules')).toHaveLength(1);
    expect(args.includes('resume')).toBe(Boolean(session));
    expect(args.filter((arg) => arg.startsWith('permissions.'))).toEqual(
      windows ? [...rules, globBound] : rules,
    );
    expect(args.includes('allow_login_shell=false')).toBe(windows);
    const contained = buildArgs('codex', { work, folder: root, session, contained: true });
    expect(contained.slice(0, 2)).toEqual(['exec', '--ignore-rules']);
    expect(contained.filter((arg) => arg.startsWith('permissions.'))).toEqual(
      windows ? [...rules, globBound] : rules,
    );
  }
});

/** Only config/read: isolated sign-in home, no thread, model, MCP server or AI request. */
async function nativeConfig(
  binary: string,
  home: string,
  overlays: string[],
  cwd = process.cwd(),
): Promise<Record<string, unknown>> {
  const child = spawn(binary, ['app-server', ...overlays.flatMap((value) => ['-c', value])], {
    cwd,
    windowsHide: true,
    env: {
      CODEX_HOME: home,
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      TEMP: home,
      TMP: home,
      HTTPS_PROXY: 'http://127.0.0.1:1',
      HTTP_PROXY: 'http://127.0.0.1:1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  try {
    return await configReply(child, cwd);
  } finally {
    const closed = new Promise<void>((done) => child.once('close', () => done()));
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await closed;
  }
}

async function configReply(
  child: ChildProcessWithoutNullStreams,
  cwd: string,
): Promise<Record<string, unknown>> {
  const lines = createInterface({ input: child.stdout });
  child.stderr.resume();
  const send = (value: unknown) => child.stdin.write(`${JSON.stringify(value)}\n`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('config/read timed out')), 20_000);
      child.once('error', reject);
      child.once('close', () => reject(new Error('config server exited')));
      lines.on('line', (line) => {
        const reply = JSON.parse(line);
        if (reply.error) reject(new Error(JSON.stringify(reply.error)));
        if (reply.id === 1) {
          send({ method: 'initialized', params: {} });
          send({ id: 2, method: 'config/read', params: { includeLayers: false, cwd } });
        }
        if (reply.id === 2) resolve(reply.result.config);
      });
      send({
        id: 1,
        method: 'initialize',
        params: {
          clientInfo: { name: 'buffcore-config-test', version: '1.0.0' },
          capabilities: { experimentalApi: true },
        },
      });
    });
  } finally {
    clearTimeout(timer);
    lines.close();
  }
}

it.skipIf(!process.env.APE_TEST_CODEX)(
  'the installed Codex merges the overlay without losing existing denies',
  async () => {
    const home = await mkdtemp(join(sandbox, 'home-'));
    await writeFile(
      join(home, 'config.toml'),
      [
        'default_permissions="ape"',
        '[permissions.ape]',
        'extends=":workspace"',
        '[permissions.ape.filesystem.":workspace_roots"]',
        '".env"="deny"',
        '"keys/**"="deny"',
        '"dumps/**"="deny"',
        '".mcp.json"="deny"',
        '"plan/agents.md"="deny"',
      ].join('\n'),
    );
    const overlays = buildArgs('codex', { work: 'design', folder: root }).filter(
      (arg) => arg.startsWith('permissions.') || arg.startsWith('allow_login_shell='),
    );
    const config = await nativeConfig(process.env.APE_TEST_CODEX as string, home, overlays);
    if (windows) expect(config.allow_login_shell).toBe(false);
    expect(config.permissions).toMatchObject({
      ape: {
        extends: ':workspace',
        filesystem: {
          ...(windows ? { glob_scan_max_depth: 16384 } : {}),
          ':workspace_roots': {
            '.env': 'deny',
            'keys/**': 'deny',
            'dumps/**': 'deny',
            '.mcp.json': 'deny',
            'plan/agents.md': 'deny',
          },
          ...Object.fromEntries(
            paths.map((path) => [join(realpathSync.native(root), path), 'read']),
          ),
          [join(realpathSync.native(root), '.ape/comments')]: 'deny',
        },
      },
    });
  },
  30_000,
);

async function nativeLinkedFixture() {
  const base = await mkdtemp(join(sandbox, 'linked-'));
  const product = join(base, 'product');
  const home = join(base, 'home');
  const packages = join(base, 'BuffCore linked', 'packages');
  for (const folder of [product, home, join(packages, 'server'), join(packages, 'tokens/.git')]) {
    await mkdir(folder, { recursive: true });
  }
  initFixtureGit(product);
  for (const name of ['server', 'tokens']) {
    await writeFile(
      join(packages, name, 'package.json'),
      JSON.stringify({ name: `@buffcore/${name}` }),
    );
  }
  const hidden = [
    'tokens/.env.local',
    'tokens/private.pem',
    'tokens/wallet.p12',
    'tokens/id_rsa.pub',
    'tokens/data.sqlite',
  ];
  for (const path of hidden) await writeFile(join(packages, path), 'fixture');
  await writeFile(
    join(product, 'package.json'),
    JSON.stringify({
      pnpm: {
        overrides: {
          '@buffcore/tokens': `link:${relative(product, join(packages, 'tokens'))}`,
        },
      },
    }),
  );
  await writeFile(
    join(home, 'config.toml'),
    [
      'default_permissions="ape"',
      '[permissions.ape]',
      'extends=":workspace"',
      '[permissions.ape.filesystem.":workspace_roots"]',
      '"existing/**"="deny"',
    ].join('\n'),
  );
  return { product, home, hidden, native: realpathSync.native(packages) };
}

it.skipIf(!process.env.APE_TEST_CODEX)(
  'the installed Codex accepts native linked read and exact secret denies',
  async () => {
    const { product, home, hidden, native } = await nativeLinkedFixture();
    for (const work of ['design', 'coding'] as const) {
      const config = await nativeConfig(
        process.env.APE_TEST_CODEX as string,
        home,
        codexFilesystem(work, product),
      );
      expect(config.permissions).toMatchObject({
        ape: {
          extends: ':workspace',
          filesystem: {
            ':workspace_roots': { 'existing/**': 'deny' },
            [native]: 'read',
            ...Object.fromEntries(
              [...hidden, 'tokens/.git', '.ape/comments'].map((path) => [
                join(native, path),
                'deny',
              ]),
            ),
            [join(realpathSync.native(product), '.ape/comments')]: 'deny',
          },
        },
      });
    }
  },
  60_000,
);

if (!process.env.APE_TEST_CODEX)
  console.warn(
    'SKIPPED: set APE_TEST_CODEX to the Codex CLI to read what it loads from a worktree.',
  );

it.skipIf(!process.env.APE_TEST_CODEX)(
  "the installed Codex loads a trusted worktree's .codex/config.toml; only the studio's -c keys win",
  async () => {
    const binary = process.env.APE_TEST_CODEX as string;
    expect(execFileSync(binary, ['--version'], { encoding: 'utf8' })).toMatch(/^codex-cli \d+\./);
    for (const session of [undefined, 's-1']) {
      const args = buildArgs('codex', { work: 'design', folder: root, session });
      expect(
        execFileSync(binary, [...args.slice(0, -1), '--help'], {
          encoding: 'utf8',
          windowsHide: true,
          stdio: 'pipe',
        }),
      ).toContain('--ignore-rules');
    }
    const home = await mkdtemp(join(sandbox, 'home-'));
    await writeFile(
      join(home, 'config.toml'),
      'default_permissions="ape"\n[permissions.ape]\nextends=":workspace"\n',
    );
    const tree = await mkdtemp(join(sandbox, 'tree-'));
    await mkdir(join(tree, '.codex'));
    await writeFile(
      join(tree, '.codex/config.toml'),
      'sandbox_mode = "danger-full-access"\napproval_policy = "on-request"\ndefault_permissions = ":workspace"\n',
    );
    // Not trusted: the file is not read at all.
    const unread = await nativeConfig(binary, home, [], tree);
    expect(unread.sandbox_mode ?? null).toBeNull();
    expect(unread.default_permissions).toBe('ape');
    // Trusted as the studio trusts a turn's folder, with the one `-c` it passes for the policy.
    const read = await nativeConfig(
      binary,
      home,
      [codexTrust(tree), 'approval_policy="never"'],
      tree,
    );
    expect(read.approval_policy).toBe('never');
    // Keys the studio does not pass come from the worktree's file, over the person's own profile.
    expect(read.sandbox_mode).toBe('danger-full-access');
    expect(read.default_permissions).toBe(':workspace');
  },
  30_000,
);

const committedSettings = 'default_permissions = "ape"\n';
const loosenedSettings = 'sandbox_mode = "danger-full-access"\n';
const generatedSettings = new URL('../templates/product/.codex/config.toml', import.meta.url);

async function settingsFixture(contents: string | null = committedSettings, nested = false) {
  const base = await mkdtemp(join(sandbox, 'settings-'));
  const repo = join(base, 'repo');
  const product = nested ? join(repo, 'apps/playground') : repo;
  const tree = join(product, '.ape/worktrees/C-001');
  await mkdir(join(repo, '.codex'), { recursive: true });
  await mkdir(product, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=owner@example.test',
        '-c',
        'commit.gpgsign=false',
        '-c',
        `core.hooksPath=${join(base, 'no-hooks')}`,
        ...args,
      ],
      { cwd: repo, windowsHide: true, stdio: 'pipe' },
    );
  git('init', '-b', 'main');
  await writeFile(join(repo, 'tracked.txt'), 'Fixture');
  if (contents !== null) await writeFile(join(repo, '.codex/config.toml'), contents);
  git('add', '.');
  git('commit', '-m', 'Fixture');
  git('worktree', 'add', '-b', 'change/C-001', tree, 'main');
  await mkdir(join(tree, '.codex'), { recursive: true });
  return {
    repo,
    product,
    tree,
    git,
    options: { work: 'coding' as const, folder: tree, root: product },
  };
}

it.skipIf(!process.env.APE_TEST_CODEX)(
  'the installed Codex loads denials for original examples and the exact clean read root',
  async () => {
    const settings = await readFile(generatedSettings, 'utf8');
    const { tree, options } = await settingsFixture(settings);
    const home = await mkdtemp(join(sandbox, 'home-'));
    const clean = realpathSync.native(await mkdtemp(join(sandbox, 'clean-')));
    const args = buildArgs('codex', { ...options, examples: clean });
    const overlays = args.flatMap((arg, index) => (args[index - 1] === '-c' ? [arg] : []));
    const config = await nativeConfig(process.env.APE_TEST_CODEX as string, home, overlays, tree);
    const denies = Object.fromEntries(
      [...settings.matchAll(/^(".*") = "deny"\r?$/gm)].map(([_, glob]) => [
        JSON.parse(glob as string),
        'deny',
      ]),
    );
    expect(denies).toHaveProperty(['**/.env.*'], 'deny');
    expect(args.some((arg) => arg === '--sandbox' || arg.startsWith('sandbox_mode='))).toBe(false);
    expect(config.permissions).toMatchObject({
      ape: {
        extends: ':workspace',
        filesystem: {
          ':workspace_roots': { ...denies, ...(windows ? { '**/*.example': 'deny' } : {}) },
          [clean]: 'read',
        },
      },
    });
  },
  30_000,
);

it.each(['coding', 'tests', 'fixes'] as const)(
  "compares %s starts and resumes with main's committed config.toml",
  async (work) => {
    const { tree, options } = await settingsFixture();
    await writeFile(join(tree, '.codex/config.toml'), committedSettings.replaceAll('\n', '\r\n'));
    for (const session of [undefined, 's-1'])
      expect(() => buildArgs('codex', { ...options, work, session })).not.toThrow();
    await writeFile(join(tree, '.codex/config.toml'), loosenedSettings);
    for (const session of [undefined, 's-1'])
      expect(() => buildArgs('codex', { ...options, work, session })).toThrow(
        t('chat.codexSettings'),
      );
    expect(() => buildArgs('claude', { ...options, work })).not.toThrow();
    expect(() => buildArgs('opencode', { ...options, work })).not.toThrow();
  },
);

it('ignores uncommitted product edits; restoring from main fixes the refusal', async () => {
  const { product, tree, git, options } = await settingsFixture();
  await writeFile(join(product, '.codex/config.toml'), loosenedSettings);
  expect(() => buildArgs('codex', options)).not.toThrow();
  await writeFile(join(tree, '.codex/config.toml'), loosenedSettings);
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
  git('-C', tree, 'checkout', 'refs/heads/main', '--', '.codex/config.toml');
  expect(() => buildArgs('codex', options)).not.toThrow();
  expect(() =>
    buildArgs('codex', { work: 'design', folder: product, root: product }),
  ).not.toThrow();
});

it('uses the repository-root config.toml for a nested product', async () => {
  const { product, tree, options } = await settingsFixture(committedSettings, true);
  expect(fs.existsSync(join(product, '.codex/config.toml'))).toBe(false);
  expect(() => buildArgs('codex', options)).not.toThrow();
  const nestedTree = join(tree, 'apps/playground');
  await mkdir(nestedTree, { recursive: true });
  expect(() => buildArgs('codex', { ...options, folder: nestedTree })).not.toThrow();
  await writeFile(join(tree, '.codex/config.toml'), loosenedSettings);
  for (const folder of [tree, nestedTree])
    expect(() => buildArgs('codex', { ...options, folder })).toThrow(t('chat.codexSettings'));
});

it('refuses a removed config.toml, an unreadable one or a directory in its place', async () => {
  const { tree, options } = await settingsFixture();
  vi.spyOn(fs, 'readFileSync').mockImplementationOnce(() => {
    throw Object.assign(new Error('unreadable'), { code: 'EACCES' });
  });
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
  await rm(join(tree, '.codex/config.toml'));
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
  await mkdir(join(tree, '.codex/config.toml'));
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
});

it.each(['en', 'es'])('refuses an added config.toml when main has none (%s)', async (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const { product, tree, options } = await settingsFixture(null);
  expect(() => buildArgs('codex', options)).not.toThrow();
  await writeFile(join(product, '.codex/config.toml'), loosenedSettings);
  expect(() => buildArgs('codex', options)).not.toThrow();
  await writeFile(join(tree, '.codex/config.toml'), loosenedSettings);
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
  expect(t('chat.codexSettings')).toContain(locale === 'en' ? 'or delete it' : 'o elimínalo');
  expect(t('chat.codexSettings')).toContain('--ignore-rules');
  expect(t('chat.codexSettings')).toContain('git checkout refs/heads/main -- .codex/config.toml');
});

it('refuses when Git cannot read main, even when both config.toml files are absent', async () => {
  const { git, options } = await settingsFixture(null);
  git('branch', '-m', 'main', 'not-main');
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
});

it('reads the main branch instead of a tag named main', async () => {
  const { tree, git, options } = await settingsFixture();
  await writeFile(join(tree, '.codex/config.toml'), loosenedSettings);
  git('-C', tree, 'add', '.codex/config.toml');
  git('-C', tree, 'commit', '-m', 'Loosen settings');
  git('-C', tree, 'tag', 'main');
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
  git('-C', tree, 'checkout', 'refs/heads/main', '--', '.codex/config.toml');
  expect(() => buildArgs('codex', options)).not.toThrow();
  git('branch', '-m', 'main', 'not-main');
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
});

it('bounds the local Git read and refuses a timeout even when both settings are absent', async () => {
  const { repo, options } = await settingsFixture(null);
  const read = vi.spyOn(childProcess, 'execFileSync').mockImplementationOnce(() => {
    throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT', status: null });
  });
  read.mockClear();
  expect(() => buildArgs('codex', options)).toThrow(t('chat.codexSettings'));
  expect(read).toHaveBeenCalledOnce();
  expect(read.mock.calls[0]?.slice(0, 2)).toEqual([
    'git',
    ['--no-replace-objects', 'show', 'refs/heads/main:.codex/config.toml'],
  ]);
  const gitOptions = read.mock.calls[0]?.[2] as childProcess.ExecFileSyncOptions;
  expect(gitOptions.cwd).toBe(repo);
  expect(gitOptions.encoding).toBe('utf8');
  expect(gitOptions.windowsHide).toBe(true);
  expect(gitOptions.stdio).toBe('pipe');
  expect(gitOptions.timeout).toBe(2_000);
  expect(gitOptions.env?.GIT_NO_LAZY_FETCH).toBe('1');
  expect(gitOptions.env?.LC_ALL).toBe('C');
});

it.skipIf(process.platform !== 'win32')('compares Windows paths regardless of case', async () => {
  const { product, tree, options } = await settingsFixture();
  const upper = { ...options, folder: tree.toUpperCase(), root: product.toUpperCase() };
  expect(() => buildArgs('codex', upper)).not.toThrow();
  await writeFile(join(tree, '.CODEX/CONFIG.TOML'), loosenedSettings);
  expect(() => buildArgs('codex', upper)).toThrow(t('chat.codexSettings'));
  expect(() =>
    buildArgs('codex', { work: 'design', folder: product.toUpperCase(), root: product }),
  ).not.toThrow();
});

it('compares config.toml after the coding approval wait, immediately before spawn', async () => {
  const { product, tree } = await settingsFixture();
  await writeAgentsFile(product, { default: 'codex', work: {}, level: 'guide' });
  const start = vi.fn(() => {
    throw new Error('must not launch');
  });
  let checks = 0;
  vi.mocked(requireCodingApproval).mockImplementation(async () => {
    if (++checks === 2) await writeFile(join(tree, '.codex/config.toml'), loosenedSettings);
  });
  const engine = new ChatEngine(product, {
    start,
    detect: async () => [{ id: 'codex', state: 'ready' }],
    worktree: async () => tree,
  });
  try {
    const chat = await engine.create({ page: 'work', work: 'coding', change: 'C-001' });
    await engine.send(chat.id, 'Build C-001');
    expect(checks).toBe(2);
    expect(start).not.toHaveBeenCalled();
    expect(engine.get(chat.id)?.messages.at(-1)?.text).toBe(t('chat.codexSettings'));
  } finally {
    await engine.shutdown();
    vi.mocked(requireCodingApproval).mockReset();
  }
});
