import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { type Chat, WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { codexFilesystem, withLinkedPermissions } from './commands/ui/chat/codex-permissions.ts';
import * as linked from './commands/ui/chat/linked.ts';
import { linkedPackages } from './commands/ui/chat/linked.ts';
import {
  claudeLinked,
  SHIM_PERMISSION_ARGS,
  shimPermissionArgs,
} from './commands/ui/chat/permissions.ts';
import { agentStart } from './commands/ui/chat/process.ts';
import { buildArgs, composePrompt } from './commands/ui/chat/prompt.ts';

const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-u16-linked-'));
const works = [...WORK, 'loop'] as const;
const secrets = [
  '**/.env*',
  '**/.secrets/**',
  '**/*.pem',
  '**/*.key',
  '**/*.p12',
  '**/*.pfx',
  '**/id_rsa*',
  '**/id_ed25519*',
  '**/*.dump',
  '**/*.db',
  '**/*.sqlite',
  '**/.git/**',
];
const secretFiles = [
  'tokens/.env.local',
  'tokens/.envrc',
  'tokens/key.pem',
  'tokens/key.key',
  'tokens/key.p12',
  'tokens/key.pfx',
  'tokens/id_rsa.pub',
  'tokens/id_ed25519-backup',
  'tokens/data.dump',
  'tokens/data.db',
  'tokens/data.sqlite',
  ['tokens', '.ssh', 'id_ed25519'].join('/'),
  'tokens/.config/id_rsa',
  'tokens/.hidden/.env',
  'tokens/.cache/x/key.pem',
  'tokens/.turbo/a.db',
];
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync: vi.fn(fs.readFileSync),
    statSync: vi.fn(fs.statSync),
    readdirSync: vi.fn(fs.readdirSync),
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  if (!sandbox.startsWith(`${resolve(tmpdir())}${sep}`))
    throw new Error('outside temporary directory');
  await rm(sandbox, { recursive: true, force: true });
});

async function checkout(base: string, name = 'BuffCore with spaces') {
  const root = join(base, name);
  for (const pkg of ['server', 'tokens', 'ui']) {
    await mkdir(join(root, 'packages', pkg), { recursive: true });
    await writeFile(
      join(root, 'packages', pkg, 'package.json'),
      JSON.stringify({ name: `@buffcore/${pkg}` }),
    );
  }
  return realpathSync.native(root);
}

async function fixture() {
  const base = await mkdtemp(join(sandbox, 'linked-'));
  const product = join(base, 'product');
  await mkdir(product);
  const core = await checkout(base);
  const packages = join(core, 'packages');
  const spec = (pkg: string) =>
    `link:${relative(product, join(packages, pkg)).replaceAll('\\', '/')}`;
  const overrides = { '@buffcore/tokens': spec('tokens'), '@buffcore/ui': spec('ui') };
  await manifest(product, {});
  return { base, product, core, packages, overrides };
}

async function manifest(product: string, overrides: unknown) {
  await writeFile(join(product, 'package.json'), JSON.stringify({ pnpm: { overrides } }));
}

function claudeRead(args: readonly string[]): string {
  const read = args.find((arg) => /^Read\(\/\//.test(arg) && arg.endsWith('/packages/**)'));
  expect(read).toBeDefined();
  return read as string;
}

function claudeDenies(read: string): string[] {
  const path = read.slice(5, -4);
  return [`Edit(${path}/**)`, ...secrets.map((secret) => `Read(${path}/${secret})`)];
}

function codexEntries(packages: string): string[] {
  return [
    `${JSON.stringify(packages)}="read"`,
    ...[
      ...secretFiles,
      'tokens/.git',
      'tokens/.secrets',
      'tokens/.hidden/.git',
      'tokens/.hidden/.secrets',
      '.ape/comments',
      'tokens/.ape/comments',
    ]
      .sort()
      .map((secret) => `${JSON.stringify(join(packages, secret))}="deny"`),
  ];
}

async function seedSecrets(packages: string): Promise<void> {
  for (const file of secretFiles) {
    await mkdir(dirname(join(packages, file)), { recursive: true });
    await writeFile(join(packages, file), 'fixture');
  }
  for (const dir of [
    'tokens/.git',
    'tokens/.secrets',
    'tokens/.hidden/.git',
    'tokens/.hidden/.secrets',
    'tokens/node_modules',
    'tokens/.ape',
  ]) {
    await mkdir(join(packages, dir), { recursive: true });
    await writeFile(join(packages, dir, 'excluded.key'), 'fixture');
  }
}

it.each([
  ['C:\\BuffCore source\\packages', '//c/BuffCore source/packages'],
  ['D:\\src\\BuffCore\\packages', '//d/src/BuffCore/packages'],
  ['/tmp/BuffCore/packages', '//tmp/BuffCore/packages'],
])('pins Claude absolute Read and Edit syntax for %s', (folder, absolute) => {
  vi.spyOn(linked, 'linkedPackages').mockReturnValue(folder);
  expect(claudeLinked('product')).toEqual({
    allowed: [`Read(${absolute}/**)`],
    denied: [`Edit(${absolute}/**)`, ...secrets.map((secret) => `Read(${absolute}/${secret})`)],
  });
});

it('scans each product once per launch and discards the cache before the next launch', async () => {
  const products = await Promise.all([fixture(), fixture()]);
  for (const item of products) await manifest(item.product, item.overrides);
  const count = (packages: string) =>
    vi.mocked(readdirSync).mock.calls.filter(([folder]) => folder === packages).length;
  withLinkedPermissions(() => {
    for (const { product } of products) {
      buildArgs('codex', { work: 'design', folder: product });
      codexFilesystem('design', product);
      codexFilesystem('coding', product);
    }
  });
  for (const { packages } of products) expect(count(packages)).toBe(1);
  const { product, packages } = products[0] as Awaited<ReturnType<typeof fixture>>;
  withLinkedPermissions(() => codexFilesystem('coding', product));
  expect(count(packages)).toBe(2);
  await manifest(product, {});
  const after = withLinkedPermissions(() => codexFilesystem('coding', product));
  expect(after[0]).not.toContain(`${JSON.stringify(packages)}="read"`);
  expect(count(packages)).toBe(2);
});

it('never walks a junction out of the linked packages folder', async () => {
  const { base, product, packages, overrides } = await fixture();
  const external = join(base, 'external');
  await mkdir(external);
  await writeFile(join(external, 'outside.key'), 'fixture');
  const junction = join(packages, 'tokens/reference');
  await symlink(external, junction, process.platform === 'win32' ? 'junction' : 'dir');
  await manifest(product, overrides);
  const [rules] = codexFilesystem('coding', product);
  expect(rules).not.toContain('outside.key');
  expect(
    vi
      .mocked(readdirSync)
      .mock.calls.some(([folder]) => folder === external || folder === junction),
  ).toBe(false);
});

it.each(works)('adds only read-only linked packages to every %s start and resume', async (work) => {
  const { product, packages, overrides } = await fixture();
  for (const args of [
    ['init', '-b', 'main'],
    ['add', 'package.json'],
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=owner@example.test',
      '-c',
      'commit.gpgsign=false',
      '-c',
      `core.hooksPath=${join(product, 'no-hooks')}`,
      'commit',
      '-m',
      'Fixture',
    ],
  ])
    execFileSync('git', args, { cwd: product, windowsHide: true, stdio: 'pipe' });
  await seedSecrets(packages);
  const folder = join(product, '.ape/worktrees/C-016');
  await mkdir(folder, { recursive: true });
  for (const session of [undefined, 'session-16']) {
    await manifest(product, {});
    const options = { work, folder, root: product, session, contained: true };
    const baselineClaude = buildArgs('claude', options);
    const baselineCodex = buildArgs('codex', options);
    const baselineOpenCode = buildArgs('opencode', options);
    await manifest(product, overrides);
    const claude = buildArgs('claude', options);
    expect(claude).not.toContain('--add-dir');
    const read = claudeRead(claude);
    expect(
      claude.slice(claude.indexOf('--allowedTools') + 1, claude.indexOf('--disallowedTools')),
    ).toEqual([
      ...baselineClaude.slice(
        baselineClaude.indexOf('--allowedTools') + 1,
        baselineClaude.indexOf('--disallowedTools'),
      ),
      read,
    ]);
    const denies = claudeDenies(read);
    expect(claude.slice(claude.indexOf('--disallowedTools') + 1)).toEqual([
      // The stream-json flag stays last, after every rule.
      ...baselineClaude.slice(baselineClaude.indexOf('--disallowedTools') + 1, -2),
      ...denies,
      ...baselineClaude.slice(-2),
    ]);
    expect(claude.filter((arg) => ![read, ...denies].includes(arg))).toEqual(baselineClaude);
    for (const arg of [read, ...denies]) {
      expect(SHIM_PERMISSION_ARGS.has(arg)).toBe(false);
      expect(shimPermissionArgs(product).has(arg)).toBe(true);
    }
    const codex = buildArgs('codex', options);
    const entries = codexEntries(packages).join(',');
    expect(codex.find((arg) => arg.startsWith('permissions.ape.filesystem='))).toContain(entries);
    expect(codex.map((arg) => arg.replace(`${entries},`, ''))).toEqual(baselineCodex);
    // OpenCode's runtime overlay is owned by process.ts (U2); never grant it write-capable access.
    expect(buildArgs('opencode', options)).toEqual(baselineOpenCode);
  }
});

it('recognizes a checkout only from manifest data and real package folders', async () => {
  const { product, packages, overrides } = await fixture();
  await manifest(product, overrides);
  expect(linkedPackages(product)).toBe(packages);
  await writeFile(
    join(product, 'package.json'),
    JSON.stringify({
      scripts: { prepare: 'exit 99' },
      pnpm: { overrides },
    }),
  );
  expect(linkedPackages(product)).toBe(packages);
});

it.each([
  'unlinked',
  'non-buffcore',
  'missing',
  'outside',
  'malformed',
  'partial',
  'mixed',
  'wrong-name',
  'no-package',
  'not-directory',
  'empty-link',
  'non-string',
  'array',
] as const)('adds nothing for %s overrides, including whole argument lists', async (kind) => {
  const { base, product, overrides, packages } = await fixture();
  const options = works.flatMap((work) =>
    [undefined, 'session-16'].flatMap((session) =>
      (['claude', 'codex', 'opencode'] as const).map((agent) => ({
        agent,
        work,
        session,
        folder: product,
        contained: true,
      })),
    ),
  );
  const baseline = options.map(({ agent, ...option }) => buildArgs(agent, option));
  const outside = join(base, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, 'package.json'), '{"name":"@buffcore/tokens"}');
  const other = await checkout(base, 'another checkout');
  const data: Record<typeof kind, unknown> = {
    unlinked: {},
    'non-buffcore': { ordinary: overrides['@buffcore/tokens'] },
    missing: { '@buffcore/tokens': 'link:../missing' },
    outside: { '@buffcore/tokens': `link:${outside}` },
    malformed: null,
    partial: { ...overrides, '@buffcore/server': '0.8.7' },
    mixed: { ...overrides, '@buffcore/server': `link:${join(other, 'packages/server')}` },
    'wrong-name': { '@buffcore/server': overrides['@buffcore/tokens'] },
    'no-package': { '@buffcore/missing': `link:${join(packages, 'missing')}` },
    'not-directory': { '@buffcore/tokens': `link:${join(packages, 'tokens/package.json')}` },
    'empty-link': { '@buffcore/tokens': 'link:' },
    'non-string': { '@buffcore/tokens': { link: 'tokens' } },
    array: [overrides],
  };
  await mkdir(join(packages, 'missing'));
  await manifest(product, data[kind]);
  expect(linkedPackages(product)).toBeUndefined();
  expect(options.map(({ agent, ...option }) => buildArgs(agent, option))).toEqual(baseline);
});

it('fails closed for broken JSON, missing manifests and a partly missing checkout', async () => {
  const { product, packages, overrides } = await fixture();
  await writeFile(join(product, 'package.json'), '{');
  expect(linkedPackages(product)).toBeUndefined();
  await rm(join(product, 'package.json'));
  expect(linkedPackages(product)).toBeUndefined();
  await manifest(product, overrides);
  await rm(join(packages, 'ui/package.json'));
  expect(linkedPackages(product)).toBeUndefined();
  await manifest(product, { '@buffcore/tokens': overrides['@buffcore/tokens'] });
  await rm(join(packages, 'server/package.json'));
  expect(linkedPackages(product)).toBeUndefined();
});

it('does not follow a package junction outside the checkout', async () => {
  const { base, product, packages, overrides } = await fixture();
  const external = join(base, 'external');
  await mkdir(external);
  await writeFile(join(external, 'package.json'), '{"name":"@buffcore/ui"}');
  await rm(join(packages, 'ui'), { recursive: true });
  await symlink(external, join(packages, 'ui'), process.platform === 'win32' ? 'junction' : 'dir');
  await manifest(product, overrides);
  expect(linkedPackages(product)).toBeUndefined();
});

it('refuses packages as a junction to its own checkout, including its root .env', async () => {
  const { base, product } = await fixture();
  const core = join(base, 'loop checkout');
  for (const name of ['server', 'ui']) {
    await mkdir(join(core, name), { recursive: true });
    await writeFile(
      join(core, name, 'package.json'),
      JSON.stringify({ name: `@buffcore/${name}` }),
    );
  }
  await writeFile(join(core, '.env'), 'fixture');
  await symlink(core, join(core, 'packages'), process.platform === 'win32' ? 'junction' : 'dir');
  const baseline = buildArgs('codex', { work: 'coding', folder: product });
  await manifest(product, { '@buffcore/ui': `link:${join(core, 'packages/ui')}` });
  expect(linkedPackages(product)).toBeUndefined();
  expect(buildArgs('codex', { work: 'coding', folder: product })).toEqual(baseline);
});

it('refuses a package under checkout/apps instead of checkout/packages', async () => {
  const { core, product } = await fixture();
  const folder = join(core, 'apps/foo');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'package.json'), '{"name":"@buffcore/foo"}');
  await manifest(product, { '@buffcore/foo': `link:${folder}` });
  expect(linkedPackages(product)).toBeUndefined();
});

it('refuses a product that is the linked packages folder itself', async () => {
  const { packages } = await fixture();
  await manifest(packages, { '@buffcore/ui': 'link:./ui' });
  expect(linkedPackages(packages)).toBeUndefined();
});

it.each(['nested checkout', '.ape/worktrees/fake'])(
  'refuses a fake checkout under the product: %s',
  async (name) => {
    const { product } = await fixture();
    const core = await checkout(product, name);
    await manifest(product, { '@buffcore/ui': `link:${join(core, 'packages/ui')}` });
    expect(linkedPackages(product)).toBeUndefined();
  },
);

it.each(['%', '*', '?', '"', '<', '>', '!', '[', ']', '{', '}'])(
  'refuses the path character %s before resolving it away',
  async (character) => {
    const { product, packages } = await fixture();
    await manifest(product, { '@buffcore/ui': `link:${packages}/${character}/../ui` });
    expect(linkedPackages(product)).toBeUndefined();
  },
);

async function blockNetworkIo() {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  const native = realpathSync.native;
  const reject = (path: unknown) => {
    if (/^[\\/]{2}/.test(String(path))) throw new Error('network I/O forbidden in this test');
  };
  const canonical = vi.spyOn(realpathSync, 'native').mockImplementation((path) => {
    reject(path);
    return native(path);
  });
  vi.mocked(readFileSync).mockImplementation(((path: unknown, ...args: unknown[]) => {
    reject(path);
    return Reflect.apply(actual.readFileSync, null, [path, ...args]);
  }) as typeof readFileSync);
  vi.mocked(statSync).mockImplementation(((path: unknown, ...args: unknown[]) => {
    reject(path);
    return Reflect.apply(actual.statSync, null, [path, ...args]);
  }) as typeof statSync);
  return {
    canonical,
    native,
    calls: () => [
      ...canonical.mock.calls,
      ...vi.mocked(readFileSync).mock.calls,
      ...vi.mocked(statSync).mock.calls,
    ],
  };
}

it.each([
  '\\\\203.0.113.16\\share\\ui',
  '//203.0.113.16/share/ui',
  '\\\\?\\UNC\\203.0.113.16\\share\\ui',
  '\\\\.\\203.0.113.16\\share\\ui',
])('never sends the network link %s to the filesystem', async (path) => {
  const { product } = await fixture();
  await manifest(product, { '@buffcore/ui': `link:${path}` });
  const io = await blockNetworkIo();
  expect(linkedPackages(product)).toBeUndefined();
  expect(io.calls().some(([arg]) => /^[\\/]{2}/.test(String(arg)))).toBe(false);
});

it.each(['\\\\203.0.113.16\\share\\ui', '//203.0.113.16/share/ui'])(
  'refuses a canonical package path on another host: %s',
  async (network) => {
    const { product, packages, overrides } = await fixture();
    await manifest(product, overrides);
    const io = await blockNetworkIo();
    io.canonical.mockImplementation((path) =>
      String(path) === join(packages, 'tokens') ? network : io.native(path),
    );
    expect(linkedPackages(product)).toBeUndefined();
    expect(
      [...vi.mocked(readFileSync).mock.calls, ...vi.mocked(statSync).mock.calls].some(([arg]) =>
        /^[\\/]{2}/.test(String(arg)),
      ),
    ).toBe(false);
  },
);

it('does not retain linked shim rules after unlinking', async () => {
  const { product, overrides } = await fixture();
  const baseline = [...SHIM_PERMISSION_ARGS];
  await manifest(product, overrides);
  const read = claudeRead([...shimPermissionArgs(product)]);
  expect(shimPermissionArgs(product).has(read)).toBe(true);
  buildArgs('claude', { folder: product, work: 'design' });
  expect([...SHIM_PERMISSION_ARGS]).toEqual(baseline);
  await manifest(product, {});
  expect(shimPermissionArgs(product).has(read)).toBe(false);
  expect([...SHIM_PERMISSION_ARGS]).toEqual(baseline);
});

function linkedSentence(locale: string, folder: string): string {
  return locale.startsWith('en')
    ? `BuffCore's packages are linked from ${folder}; read them there by that path because reads through node_modules/@buffcore/ are refused; you may read them but must not change them.`
    : `Los paquetes de BuffCore están enlazados desde ${folder}; léelos allí por esa ruta porque las lecturas a través de node_modules/@buffcore/ se rechazan; puedes leerlos pero no cambiarlos.`;
}

it.each(
  ['en_US.UTF-8', 'es_ES.UTF-8'].flatMap((locale) =>
    (['claude', 'codex'] as const).map((agent) => [locale, agent] as const),
  ),
)('names the real linked folder only in the %s %s prompt', async (locale, agent) => {
  vi.stubEnv('LC_ALL', locale);
  const { product, packages, overrides } = await fixture();
  const chat = { agent, work: 'design', page: 'brand', messages: [] } as unknown as Chat;
  const folder = packages.replaceAll('\\', '/');
  const sentence = linkedSentence(locale, folder);
  expect(composePrompt(chat, product)).not.toContain(sentence);
  expect(composePrompt(chat, product)).not.toContain(folder);
  await manifest(product, overrides);
  expect(
    composePrompt(chat, product)
      .split('\n')
      .filter((line) => line === sentence),
  ).toHaveLength(1);
  await manifest(product, {});
  expect(composePrompt(chat, product)).not.toContain(sentence);
  expect(composePrompt(chat, product)).not.toContain(folder);
});

it.each(['claude', 'codex'] as const)(
  'uses forward slashes for a Windows folder in a %s prompt',
  (agent) => {
    vi.stubEnv('LC_ALL', 'en_US.UTF-8');
    vi.spyOn(linked, 'linkedPackages').mockReturnValue('C:\\BuffCore source\\packages');
    const chat = { agent, work: 'design', page: 'brand', messages: [] } as unknown as Chat;
    const prompt = composePrompt(chat, 'product');
    expect(prompt.split('\n')).toContain(linkedSentence('en', 'C:/BuffCore source/packages'));
    expect(prompt).not.toContain('C:\\BuffCore source\\packages');
  },
);

it.each(['en_US.UTF-8', 'es_ES.UTF-8'])(
  'keeps the %s OpenCode prompt free of linked-folder instructions',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const { product, packages, overrides } = await fixture();
    const chat = {
      agent: 'opencode',
      work: 'design',
      page: 'brand',
      messages: [],
    } as unknown as Chat;
    for (const links of [{}, overrides]) {
      await manifest(product, links);
      const prompt = composePrompt(chat, product);
      expect(prompt).not.toContain(linkedSentence(locale, packages.replaceAll('\\', '/')));
      expect(prompt).not.toContain(packages.replaceAll('\\', '/'));
      expect(prompt).not.toContain('node_modules/@buffcore/');
    }
  },
);

it
  .skipIf(process.platform !== 'win32')
  .each(
    (['claude', 'codex'] as const).flatMap((agent) => works.map((work) => [agent, work] as const)),
  )('keeps linked punctuation paths one Windows shim argument for %s %s', async (agent, work) => {
  const { base, product } = await fixture();
  const core = await checkout(base, 'BuffCore & ^ ; , = (with spaces)');
  const packages = join(core, 'packages');
  await manifest(product, { '@buffcore/ui': `link:${join(packages, 'ui')}` });
  const bins = join(base, 'CLI shims');
  await mkdir(bins);
  const script = join(bins, 'arguments.cjs');
  await writeFile(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');
  await writeFile(join(bins, `${agent}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
  const start = agentStart(product, { PATH: bins, SystemRoot: process.env.SystemRoot });
  const args = buildArgs(agent, { work, folder: product, contained: true });
  if (agent === 'claude') {
    const read = claudeRead(args);
    expect(args).toEqual(expect.arrayContaining([read, ...claudeDenies(read)]));
  } else {
    expect(args).toContainEqual(expect.stringContaining(`${JSON.stringify(packages)}="read"`));
    expect(args).toContainEqual(
      expect.stringContaining(`${JSON.stringify(join(packages, '.ape/comments'))}="deny"`),
    );
  }
  const child = start({ program: 'pnpm', args: ['exec', agent, ...args], json: true }, product);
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
  expect(() =>
    start({ program: 'pnpm', args: ['exec', agent, dirname(packages)], json: true }, product),
  ).toThrow();
  expect(() =>
    start({ program: 'pnpm', args: ['exec', agent, `Edit(//**/other/**)`], json: true }, product),
  ).toThrow();
  expect(await readFile(join(product, 'package.json'), 'utf8')).toContain('link:');
});
