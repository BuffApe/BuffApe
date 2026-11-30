// `ape add`, `ape catalog verify` and `ape deploy` against the signed catalog (W22, EXTENSIONS.md
// "The catalog"), on a made-up product with a catalog and key made here: installing pnpm does is
// faked (a link to a "published" folder, its integrity written into the lockfile), and the
// catalog's host is a fake fetch. What each installs, refuses and undoes.
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { add } from './commands/extension/add.ts';
import { type Catalog, keyText, signCatalog } from './commands/extension/catalog.ts';
import { catalogVerify } from './commands/extension/catalog-commands.ts';
import { extensionLines, verifyExtensions } from './commands/extension/catalog-installed.ts';
import type { Steps } from './commands/extension/steps.ts';
import { deploy } from './commands/server/deploy.ts';

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'development' }),
}));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
const native = await vi.importActual<typeof import('node:child_process')>('node:child_process');

const work = mkdtempSync(join(tmpdir(), 'ape-catalog-add-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  process.exitCode = 0;
  vi.restoreAllMocks();
  vi.mocked(execFileSync).mockImplementation(native.execFileSync);
});
let made = 0;

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const read = (path: string) => readFileSync(path, 'utf8');

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const KEY = keyText(publicKey);
const URL = 'https://library.example/catalog.json';

/** A product made by `ape create` on BuffCore 0.7.4, naming the catalog (or not). */
function product({ catalog = true } = {}): string {
  const root = join(work, `product-${made++}`);
  write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
  write(join(root, 'package.json'), '{"type":"module"}');
  write(
    join(root, 'src', 'app.ts'),
    "import product from '../buffcore.config.ts';\nexport default { product, modules: [] };\n",
  );
  const named = catalog ? `\n  catalog: { url: '${URL}', key: '${KEY}' },` : '';
  write(
    join(root, 'buffcore.config.ts'),
    `const defineProduct = (config) => config;\n\nexport default defineProduct({\n  name: 'demo',\n  buffcore: '0.7.4',\n  platforms: ['web'],\n  locales: ['en'],\n  features: [],${named}\n});\n`,
  );
  const reads = "import { extensions } from './extensions.gen.ts';\n";
  for (const surface of ['api', 'admin', 'app']) {
    const dependencies = surface === 'api' ? { '@buffcore/server': '0.7.4' } : {};
    write(
      join(root, 'apps', surface, 'package.json'),
      JSON.stringify({ name: `demo-${surface}`, dependencies }),
    );
    write(join(root, 'apps', surface, 'src', 'main.ts'), reads);
  }
  return root;
}

const PLACE = { host: 'api.sign.example', who: 'Signwell', fields: ['name', 'email'] };

/** An extension's package as a registry would serve it: a folder outside the product. */
function published(
  name: string,
  version: string,
  license = 'MIT',
  dir = join(work, `pub-${made++}`),
) {
  const manifest = {
    key: name.split('/').at(-1),
    description: 'Keeps boxes.',
    scope: 'app',
    extension: { reads: [], hosts: ['api.sign.example'], places: [PLACE] },
    routes: [
      {
        route: {
          method: 'GET',
          path: `/v1/ext/${name.split('/').at(-1)}/items`,
          name: 'list_items',
          mcp: true,
          description: 'List available items without input so a caller can choose one to inspect.',
        },
      },
    ],
    catalog: {
      en: { [`${name.split('/').at(-1)}.ready`]: 'Ready' },
      es: { [`${name.split('/').at(-1)}.ready`]: 'Listo' },
    },
  };
  write(
    join(dir, 'package.json'),
    JSON.stringify({
      name,
      version,
      license,
      type: 'module',
      exports: { '.': './index.js' },
      scripts: { test: 'vitest run' },
    }),
  );
  // Its code says when it runs: an unreviewed package's never should.
  const ran =
    "import { fileURLToPath } from 'node:url';\nglobalThis.ranPackages = [...(globalThis.ranPackages ?? []), fileURLToPath(new URL('.', import.meta.url)).slice(0, -1)];";
  write(join(dir, 'index.js'), `${ran}\nexport default ${JSON.stringify(manifest)};\n`);
  write(join(dir, 'index.test.js'), "throw new Error('compatibility must not run tests');");
  return dir;
}
const ran = () => (globalThis as { ranPackages?: string[] }).ranPackages ?? [];

const integrityOf = (id: string) => `sha512-${createHash('sha512').update(id).digest('base64')}`;
const listed = (more: object = {}) => ({
  buffcore: '>=0.7.0 <0.8.0',
  integrity: integrityOf('@acme/box@1.2.0'),
  reviewedAt: '2026-10-30T10:00:00Z',
  license: 'MIT',
  ...more,
});
const CATALOG: Catalog = {
  format: 1,
  signedAt: '2026-11-01T09:00:00Z',
  extensions: {
    '@acme/box': {
      key: 'box',
      versions: {
        '1.0.0': listed({ integrity: integrityOf('@acme/box@1.0.0') }),
        '1.1.0': listed({ withdrawn: { at: '2026-10-31T00:00:00Z', reason: 'leaks names' } }),
        '1.2.0': listed(),
        '2.0.0': listed({ buffcore: '>=0.9.0 <0.10.0' }),
      },
    },
  },
};
const serve = vi.fn(async () => JSON.stringify(signCatalog(CATALOG, PEM)));

type Registry = Record<string, { dir: string; integrity: string }>;
const registry = (...packages: [string, string, string?, string?][]): Registry =>
  Object.fromEntries(
    packages.map(([name, version, license, integrity]) => [
      `${name}@${version}`,
      {
        dir: published(name, version, license),
        integrity: integrity ?? integrityOf(`${name}@${version}`),
      },
    ]),
  );

/** Pack reviewed bytes independently of the installed copy's lockfile/license checks. */
function mockPacking(packages: Registry) {
  const staged = new Map<string, string>();
  vi.mocked(execFileSync).mockImplementation((file, args, options) => {
    const packArgs =
      file === 'npm'
        ? args
        : file.toLowerCase().endsWith('cmd.exe')
          ? (String(args?.at(-1)).match(/"[^"]*"|\S+/g) ?? [])
              .slice(1)
              .map((arg) => arg.replace(/^"|"$/g, ''))
          : undefined;
    if (packArgs) {
      const spec = String(packArgs[1]);
      const found = packages[spec];
      if (!found) throw new Error(`No fixture package ${spec}`);
      const stage = String(packArgs.at(-1));
      expect(packArgs).toEqual([
        'pack',
        spec,
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        stage,
      ]);
      staged.set(stage, found.dir);
      writeFileSync(join(stage, 'fixture.tgz'), spec);
      return Buffer.from('[{"filename":"fixture.tgz"}]');
    }
    if (file === 'tar') {
      const stage = String(options?.cwd);
      const from = staged.get(stage);
      if (!from) throw new Error(`No packed fixture at ${stage}`);
      cpSync(from, join(stage, 'package'), { recursive: true });
      return Buffer.alloc(0);
    }
    return Buffer.from(native.execFileSync(file, args, options));
  });
}

/** Fakes: install links each exact dependency to its published folder and writes the lockfile. */
function fakeSteps(packages: Registry = {}) {
  mockPacking(packages);
  const lines: string[] = [];
  const calls = { installs: 0, migrations: 0 };
  const steps: Steps = {
    install(repo) {
      calls.installs++;
      const locked: string[] = [];
      for (const surface of ['api', 'admin', 'app']) {
        const dir = join(repo, 'apps', surface);
        for (const [dep, spec] of Object.entries(
          json(join(dir, 'package.json')).dependencies ?? {},
        )) {
          const found = packages[`${dep}@${spec}`];
          const link = join(dir, 'node_modules', ...dep.split('/'));
          if (!found) continue;
          rmSync(link, { recursive: true, force: true });
          mkdirSync(dirname(link), { recursive: true });
          symlinkSync(found.dir, link, 'junction');
          locked.push(`  '${dep}@${spec}':\n    resolution: {integrity: '${found.integrity}'}\n`);
        }
      }
      write(
        join(repo, 'pnpm-lock.yaml'),
        `lockfileVersion: '9.0'\n\npackages:\n\n${locked.join('\n')}`,
      );
    },
    ask: async () => true,
    migrate: async () => void calls.migrations++,
    tables: async () => ({ held: [], reverted: [] }),
    log: (line) => void lines.push(line),
    refuseWhileDev: () => {},
    interactive: true,
    fetchCatalog: serve,
  };
  return { steps, lines, calls };
}

const OUTSIDE = 'extensions from outside the repository come only from the signed catalog';

describe('ape add from outside the repository', { timeout: 30_000 }, () => {
  it('refuses an incompatible packed package before installing or granting it', async () => {
    const root = product();
    const packages = registry(['@acme/box', '1.2.0']);
    const dir = packages['@acme/box@1.2.0']?.dir as string;
    const pkg = json(join(dir, 'package.json'));
    write(join(dir, 'package.json'), JSON.stringify({ ...pkg, scripts: {} }));
    const before = [
      read(join(root, 'buffcore.config.ts')),
      read(join(root, 'apps', 'api', 'package.json')),
    ];
    const { steps, calls } = fakeSteps(packages);
    await expect(add('@acme/box', { yes: true }, steps, root)).rejects.toThrow('tests:');
    expect(calls).toEqual({ installs: 0, migrations: 0 });
    expect([
      read(join(root, 'buffcore.config.ts')),
      read(join(root, 'apps', 'api', 'package.json')),
    ]).toEqual(before);
    expect(existsSync(join(root, 'apps', 'api', 'node_modules'))).toBe(false);
    expect(existsSync(join(root, 'apps', 'api', 'src', 'extensions.gen.ts'))).toBe(false);
    expect(ran()).not.toContain(dir);
  });
  it('refuses a git URL, a tarball and a folder outside the repository, changing nothing', async () => {
    const root = product();
    const api = read(join(root, 'apps', 'api', 'package.json'));
    const { steps, calls } = fakeSteps();
    for (const [spec, what] of [
      ['git+https://git.example/acme/box.git', 'a git URL'],
      ['github:acme/box', 'a git URL'],
      ['acme/box', 'a git URL (or a folder with no package.json)'],
      ['https://library.example/box-1.2.0.tgz', 'a tarball'],
      ['./box-1.2.0.tgz', 'a tarball'],
      ['file:../box', 'a URL'],
    ])
      await expect(add(spec as string, { yes: true }, steps, root)).rejects.toThrow(
        `${spec} is ${what}: ${OUTSIDE}`,
      );
    const outside = published('@acme/box', '1.2.0');
    await expect(add(outside, { yes: true }, steps, root)).rejects.toThrow(
      `${outside} is outside this repository: ${OUTSIDE}`,
    );
    // A link inside the repository to a folder outside it is outside too.
    const linked = join(root, 'extensions', 'linked');
    mkdirSync(dirname(linked), { recursive: true });
    symlinkSync(outside, linked, 'junction');
    await expect(add(linked, { yes: true }, steps, root)).rejects.toThrow(
      `${linked} is outside this repository: ${OUTSIDE}`,
    );
    expect(read(join(root, 'apps', 'api', 'package.json'))).toBe(api);
    expect(calls.installs).toBe(0);
  });

  it("installs the newest version reviewed on the product's release, exactly, and grants its places", async () => {
    const root = product();
    const packages = registry(['@acme/box', '1.0.0'], ['@acme/box', '1.2.0']);
    const { steps, lines } = fakeSteps(packages);
    await add('@acme/box', {}, steps, root);
    expect(json(join(root, 'apps', 'api', 'package.json')).dependencies['@acme/box']).toBe('1.2.0');
    expect(ran()).toContain(packages['@acme/box@1.2.0']?.dir);
    expect(lines[0]).toBe(
      `@acme/box@1.2.0, from the catalog at ${URL} (signed 2026-11-01T09:00:00Z).`,
    );
    expect(lines).toContain("  send people's data to:");
    expect(lines).toContain('    api.sign.example, run by Signwell: name, email');
    expect(lines).toContain('Its licence: MIT');
    expect(read(join(root, 'buffcore.config.ts'))).toContain(
      "    box: {\n      package: '@acme/box',\n      reads: [],\n      hosts: ['api.sign.example'],\n      places: ['api.sign.example'],\n    },",
    );
    // The version named, when the catalog lists it for this release.
    const named = product();
    await add(
      '@acme/box@1.0.0',
      { yes: true },
      fakeSteps(registry(['@acme/box', '1.0.0'])).steps,
      named,
    );
    expect(json(join(named, 'apps', 'api', 'package.json')).dependencies['@acme/box']).toBe(
      '1.0.0',
    );
  });

  it("undoes and refuses an install whose integrity or licence isn't the catalog's", async () => {
    for (const [packages, why] of [
      [
        registry(['@acme/box', '1.2.0', 'MIT', 'sha512-tampered']),
        "@acme/box@1.2.0's integrity (sha512-tampered) is not the catalog's",
      ],
      [
        registry(['@acme/box', '1.2.0', 'GPL-3.0']),
        "@acme/box@1.2.0's license (GPL-3.0) is not the catalog's (MIT)",
      ],
    ] as const) {
      const root = product();
      const config = read(join(root, 'buffcore.config.ts'));
      const { steps, calls } = fakeSteps(packages);
      await expect(add('@acme/box', { yes: true }, steps, root)).rejects.toThrow(
        `${why}: it is refused, and the install was undone.`,
      );
      expect(
        json(join(root, 'apps', 'api', 'package.json')).dependencies['@acme/box'],
      ).toBeUndefined();
      expect(read(join(root, 'buffcore.config.ts'))).toBe(config);
      expect(calls.installs).toBe(2);
      expect(ran()).not.toContain(packages['@acme/box@1.2.0']?.dir);
    }
  });

  it('refuses a withdrawn version, one reviewed on other releases, and a product with no catalog', async () => {
    const root = product();
    const { steps, calls } = fakeSteps();
    await expect(add('@acme/box@1.1.0', { yes: true }, steps, root)).rejects.toThrow(
      '@acme/box@1.1.0 was withdrawn on 2026-10-31T00:00:00Z: leaks names. Install another version.',
    );
    await expect(add('@acme/box@2.0.0', { yes: true }, steps, root)).rejects.toThrow(
      "@acme/box@2.0.0 was reviewed on BuffCore >=0.9.0 <0.10.0, not on this product's 0.7.4.",
    );
    await expect(
      add('@acme/box', { yes: true }, steps, product({ catalog: false })),
    ).rejects.toThrow('the distribution has none yet: name one in buffcore.config.ts');
    expect(calls.installs).toBe(0);
  });

  it("installs BuffCore's own at the product's release, as before, without the catalog", async () => {
    const root = product();
    serve.mockClear();
    await add(
      '@buffcore/box',
      { yes: true },
      fakeSteps(registry(['@buffcore/box', '0.7.4'])).steps,
      root,
    );
    expect(json(join(root, 'apps', 'api', 'package.json')).dependencies['@buffcore/box']).toBe(
      '0.7.4',
    );
    expect(serve).not.toHaveBeenCalled();
  });
});

/** A product with its own extension (a folder of the repository) and @acme/box from the catalog. */
async function installedProduct() {
  const root = product();
  const own = published('@demo/own', '0.1.0', 'MIT', join(root, 'extensions', 'own'));
  const { steps } = fakeSteps(
    registry(
      ['@acme/box', '1.2.0'],
      ['@acme/box', '1.1.0', 'MIT', CATALOG.extensions['@acme/box']?.versions['1.1.0']?.integrity],
    ),
  );
  await add(own, { yes: true }, steps, root);
  await add('@acme/box', { yes: true }, steps, root);
  const api = join(root, 'apps', 'api', 'package.json');
  /** Change the API's dependencies, as a hand edit would, and install. */
  const depend = (name: string, spec: string) => {
    const pkg = json(api);
    write(api, JSON.stringify({ ...pkg, dependencies: { ...pkg.dependencies, [name]: spec } }));
    steps.install(root);
  };
  return { root, depend };
}

describe('ape catalog verify and ape deploy', () => {
  it('pass a folder of the repository and a listed version with its integrity, naming the catalog', async () => {
    const { root } = await installedProduct();
    const check = await verifyExtensions(root, { fetch: serve });
    expect(check).toMatchObject({ ok: true, refused: [], catalog: { url: URL, held: false } });
    expect(extensionLines(check)).toEqual([
      `Trusted the catalog at ${URL}, this copy signed 2026-11-01T09:00:00Z.`,
      'Extensions: own from the repository, box from the catalog at 1.2.0.',
    ]);
  });

  it('refuse an unknown, a withdrawn and a mismatched extension, and one a cloud added', async () => {
    const { root, depend } = await installedProduct();
    depend('@acme/box', '1.1.0');
    const config = join(root, 'buffcore.config.ts');
    write(
      config,
      read(config).replace(
        '  },\n});',
        "    other: { package: '@acme/other', reads: [], hosts: [] },\n    ranged: { package: '@acme/ranged', reads: [], hosts: [] },\n  },\n});",
      ),
    );
    depend('@acme/other', '3.0.0');
    depend('@acme/ranged', '^3.0.0');
    const outside = published('@acme/link', '1.0.0');
    const list = {
      link: { package: '@acme/link', path: outside },
      mine: { package: '@demo/own', path: join(root, 'extensions', 'own') },
    };
    write(join(root, '.ape', 'added.json'), JSON.stringify(list));
    const check = await verifyExtensions(root, { fetch: serve });
    expect(check.ok).toBe(false);
    expect(check.refused).toEqual([
      'Extension "box" (@acme/box@1.1.0): @acme/box@1.1.0 was withdrawn on 2026-10-31T00:00:00Z: leaks names; upgrade it or remove it.',
      'Extension "other" (@acme/other@3.0.0): @acme/other@3.0.0 is not in the catalog.',
      `Extension "ranged" (@acme/ranged): it is at "^3.0.0": ${OUTSIDE}, at an exact version.`,
      'Extension "link" (@acme/link@1.0.0): @acme/link@1.0.0 is not in the catalog.',
    ]);
    // A mismatched integrity, as a lockfile changed by hand.
    depend('@acme/box', '1.2.0');
    const lock = join(root, 'pnpm-lock.yaml');
    write(lock, read(lock).replace(integrityOf('@acme/box@1.2.0'), 'sha512-changed'));
    expect((await verifyExtensions(root, { fetch: serve })).refused[0]).toBe(
      'Extension "box" (@acme/box@1.2.0): @acme/box@1.2.0\'s integrity (sha512-changed) is not the catalog\'s.',
    );
  });

  it('ape deploy refuses before any step; ape catalog verify --json exits 1 refused, 0 passed, 2 unable', async () => {
    const { root, depend } = await installedProduct();
    depend('@acme/box', '1.1.0');
    const log: string[] = [];
    const read = vi.fn();
    const result = await deploy(
      'ape@192.0.2.10',
      {},
      { root, read, remote: read, catalog: { fetch: serve }, log: (l) => void log.push(l) },
    );
    expect(result).toMatchObject({ result: 'refused', ok: false });
    expect(result.error).toBe(
      'Extension "box" (@acme/box@1.1.0): @acme/box@1.1.0 was withdrawn on 2026-10-31T00:00:00Z: leaks names; upgrade it or remove it.\nNothing was changed.',
    );
    expect(log[0]).toBe(`Trusted the catalog at ${URL}, this copy signed 2026-11-01T09:00:00Z.`);
    expect(read).not.toHaveBeenCalled();
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitOf = async (at: string) => {
      await catalogVerify({ json: true }, at, { fetch: serve });
      return process.exitCode;
    };
    expect(await exitOf(root)).toBe(1);
    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: false,
      catalog: { url: URL },
    });
    depend('@acme/box', '1.2.0');
    expect(await exitOf(root)).toBe(0);
    expect(await exitOf(join(work, 'nowhere'))).toBe(2);
    expect(existsSync(join(root, '.ape', 'catalog'))).toBe(true);
  });
});
