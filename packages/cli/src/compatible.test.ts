import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marksFor } from '@buffcore/db';
import { Command } from 'commander';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { addCheckCommand } from './commands/check.ts';
import { checkCompatible, compatible, compatibleChecks } from './commands/compatible.ts';
import { add } from './commands/extension/add.ts';
import { type Catalog, keyText, signCatalog } from './commands/extension/catalog.ts';
import { addCatalogCommands, reviewAndSign } from './commands/extension/catalog-commands.ts';
import type { Steps } from './commands/extension/steps.ts';
import * as project from './project.ts';

// Never read a developer's .env or use a live service.
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'development' }),
}));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
const native = await vi.importActual<typeof import('node:child_process')>('node:child_process');

const work = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '../.compatible-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(execFileSync).mockImplementation(native.execFileSync);
  process.exitCode = 0;
});
let next = 0;
const write = (file: string, value: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value);
};
const read = (file: string) => readFileSync(file, 'utf8');

function packedFixture(bad = false) {
  const f = fixture();
  write(
    join(f.dir, 'package.json'),
    JSON.stringify({ ...f.pkg, license: 'MIT', ...(bad ? { scripts: {} } : {}) }),
  );
  const api = join(f.root, 'apps', 'api');
  write(
    join(api, 'package.json'),
    '{"name":"demo-api","dependencies":{"@buffcore/server":"0.7.4"}}',
  );
  const bytes = Buffer.from('a hermetic test tarball');
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  const { catalog, pem } = fixtureCatalog(f, integrity);
  const extract = mockPack(f.dir, bytes);
  const install = vi.fn();
  const steps = {
    install,
    migrate: vi.fn(),
    refuseWhileDev: vi.fn(),
    log: vi.fn(),
    interactive: false,
    fetchCatalog: async () => JSON.stringify(signCatalog(catalog, pem)),
  } as unknown as Steps;
  return { ...f, api, steps, catalog, extract, install };
}

function fixtureCatalog(f: ReturnType<typeof fixture>, integrity: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const key = keyText(publicKey);
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const config = { ...f.product, catalog: { url: 'https://catalog.example/list.json', key } };
  write(
    join(f.root, 'buffcore.config.ts'),
    `const defineProduct = (p) => p;\nexport default defineProduct(${JSON.stringify(config, null, 2)});\n`,
  );
  const catalog: Catalog = {
    format: 1,
    signedAt: new Date().toISOString(),
    extensions: {
      '@acme/box': {
        key: 'box',
        versions: {
          '1.0.0': {
            buffcore: '>=0.7.0 <0.8.0',
            integrity,
            license: 'MIT',
            reviewedAt: new Date().toISOString(),
          },
        },
      },
    },
  };
  return { catalog, pem };
}

function mockPack(dir: string, bytes: Buffer) {
  const extract = vi.fn();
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
      const stage = String(packArgs.at(-1));
      expect(packArgs).toEqual([
        'pack',
        '@acme/box@1.0.0',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        stage,
      ]);
      writeFileSync(join(stage, 'box.tgz'), bytes);
      return Buffer.from('[{"filename":"box.tgz"}]');
    }
    if (file === 'tar') {
      extract();
      cpSync(dir, join(String(options?.cwd), 'package'), { recursive: true });
      return Buffer.alloc(0);
    }
    return Buffer.from(native.execFileSync(file, args, options));
  });
  return extract;
}

function fixture(changes: Record<string, unknown> = {}) {
  const root = join(work, `product-${next++}`);
  const dir = join(root, 'packages', 'box');
  const product = {
    name: 'demo',
    buffcore: '0.7.4',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: [],
  };
  write(
    join(root, 'buffcore.config.ts'),
    `const defineProduct = (p) => p;\nexport default defineProduct(${JSON.stringify(product, null, 2)});\n`,
  );
  write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n  - apps/*\n');
  write(join(root, 'package.json'), '{"name":"demo","type":"module"}');
  write(join(root, 'src', 'app.ts'), `export default ${JSON.stringify({ product, modules: [] })};`);
  const pkg = {
    name: '@acme/box',
    version: '1.0.0',
    type: 'module',
    exports: { '.': './src/server.ts' },
    scripts: { test: 'vitest run' },
  };
  write(join(dir, 'package.json'), JSON.stringify(pkg));
  const manifest = fixtureManifest(changes);
  write(join(dir, 'src', 'server.ts'), `export default ${JSON.stringify(manifest)};`);
  write(
    join(dir, 'src', 'box.test.ts'),
    "throw new Error('compatibility must never execute the tests');",
  );
  return { root, dir, manifest, product, pkg };
}

function fixtureManifest(changes: Record<string, unknown>) {
  return {
    key: 'box',
    description: 'A general extension for storing and listing boxes.',
    scope: 'app',
    requires: { buffcore: '>=0.8.0 <0.9.0' },
    extension: { reads: [], hosts: [] },
    routes: [
      {
        route: {
          method: 'GET',
          path: '/v1/ext/box/items',
          name: 'list_items',
          mcp: true,
          description:
            'List available boxes without input so a caller can choose a box to inspect.',
        },
      },
    ],
    catalog: { en: { 'box.ok': 'Ready {name}' }, es: { 'box.ok': 'Listo {name}' } },
    ...changes,
  };
}

/** A published core dependency with no tests, optionally composed beside untested own source. */
function composedFixture(own = false) {
  const f = fixture();
  const core = join(f.root, 'node_modules', '@buffcore', 'modules');
  write(
    join(core, 'package.json'),
    JSON.stringify({
      name: '@buffcore/modules',
      type: 'module',
      exports: { '.': './dist/index.js' },
    }),
  );
  write(
    join(core, 'dist', 'index.js'),
    "const defineModule = (m) => m;\nexport default defineModule({ key: 'core', description: 'Published core module.' });",
  );
  write(join(f.root, 'package.json'), '{"type":"module","scripts":{"test":"vitest run"}}');
  const imports = ["import core from '../node_modules/@buffcore/modules/dist/index.js';"];
  if (own) {
    write(
      join(f.root, 'src', 'own', 'manifest.ts'),
      "const defineModule = (m) => m;\nexport default defineModule({ key: 'own', description: 'The product own module.' });",
    );
    imports.push("import own from './own/manifest.ts';");
  }
  write(
    join(f.root, 'src', 'app.ts'),
    `${imports.join('\n')}\nexport default { product: ${JSON.stringify(f.product)}, modules: [core${own ? ', own' : ''}] };`,
  );
  return f;
}

const failure = async (dir: string, id: string) => {
  const result = await compatible(dir);
  expect(result.ok).toBe(false);
  expect(result.checks.find((c) => c.id === id)).toMatchObject({ ok: false });
  return result.checks.find((c) => c.id === id)?.problems.join('\n');
};

describe('one compatibility suite', { timeout: 30_000 }, () => {
  it('lists declared intake routes in JSON and translated text', async () => {
    const { dir } = fixture({
      routes: [
        {
          route: {
            method: 'GET',
            path: '/v1/ext/box/intake',
            name: 'read_intake',
            intake: true,
            mcp: true,
            description: 'Read the received intake records so outside apps can synchronize them.',
          },
        },
      ],
    });
    const intake = [{ key: 'box.read_intake', method: 'GET', path: '/v1/ext/box/intake' }];
    expect((await compatible(dir)).intake).toEqual(intake);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(dir, { json: true });
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0])).intake).toEqual(intake);
    await checkCompatible(dir, {});
    expect(log).toHaveBeenCalledWith('Intake: box.read_intake (GET /v1/ext/box/intake)');
  });
  it('accepts an extension without claiming data was checked or running its tests', async () => {
    const { dir } = fixture();
    expect(await compatible(dir)).toEqual({
      ok: true,
      complete: false,
      extraction: {
        exit: 'ok',
        code: 0,
        signal: null,
        sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      checks: ['contract', 'doors', 'boundaries', 'data', 'strings', 'tests'].map((id) => ({
        id,
        ok: id !== 'data',
        problems: [],
        ...(id === 'data' ? { notYet: true } : {}),
        ...(id === 'doors' ? { doorProblems: [] } : {}),
      })),
    });
    expect(compatibleChecks.every((c) => c.title.length > 0)).toBe(true);
  });

  it('reuses the kernel contract for an invalid BuffCore range', async () => {
    const { dir } = fixture({ requires: { buffcore: '>=99.0.0' } });
    expect(await failure(dir, 'contract')).toContain('needs BuffCore');
    const result = await compatible(dir);
    expect(result.checks.find((c) => c.id === 'data')).toEqual({
      id: 'data',
      ok: false,
      problems: [],
      notYet: true,
    });
    expect(result.checks.filter((c) => c.problems.length > 0).map((c) => c.id)).toEqual([
      'contract',
    ]);
  });

  it('reports a missing package manifest as a contract problem', async () => {
    const { dir } = fixture();
    write(join(dir, 'src', 'server.ts'), 'export default {};');
    expect(await failure(dir, 'contract')).toContain('manifest');
    expect((await compatible(dir)).checks.find((c) => c.id === 'doors')).toEqual({
      id: 'doors',
      ok: false,
      problems: [],
      notYet: true,
    });
  });

  it('reuses AI door checks for descriptions and the door', async () => {
    const { dir } = fixture({
      routes: [{ route: { method: 'GET', path: '/v1/ext/box/items', name: 'list_items' } }],
    });
    expect(await failure(dir, 'doors')).toContain('no_description');
    expect(await failure(dir, 'doors')).toContain('no_door');
  });

  it('reuses boundary rules and ignores test and tool access', async () => {
    const good = fixture();
    write(join(good.dir, 'src', 'calls.test.ts'), 'fetch("https://example.com");');
    write(join(good.dir, 'tools', 'inspect.ts'), 'fetch("https://example.com");');
    expect((await compatible(good.dir)).checks.find((c) => c.id === 'boundaries')?.ok).toBe(true);
    const bad = fixture();
    write(join(bad.dir, 'src', 'calls.ts'), 'fetch("https://example.com");');
    expect(await failure(bad.dir, 'boundaries')).toContain('outbound(ctx)');
  });

  it('reuses sensitive carries checks', async () => {
    const { dir } = fixture({
      routes: [
        {
          route: {
            method: 'GET',
            path: '/v1/ext/box/items',
            name: 'list_items',
            carries: ['contact'],
            closedBecause: 'box.private',
            description: 'List private box contact information for the signed in member only.',
          },
        },
      ],
    });
    expect(await failure(dir, 'contract')).toContain('without declaring it');
  });

  it('refuses a reach into another module private file', async () => {
    const { root, dir, product } = fixture();
    const other = { key: 'other', description: 'Another module.' };
    write(
      join(root, 'src', 'other', 'manifest.ts'),
      `const defineModule = (m) => m;\nexport default defineModule({key: 'other', description: 'Another module.'});`,
    );
    write(join(root, 'src', 'other', 'index.ts'), 'export const publicValue = 1;');
    write(join(root, 'src', 'other', 'private.ts'), 'export const secret = 1;');
    write(
      join(root, 'src', 'app.ts'),
      `export default ${JSON.stringify({ product, modules: [other] })};`,
    );
    write(join(dir, 'src', 'reach.ts'), "import { secret } from '../../../src/other/private.ts';");
    expect(await failure(dir, 'boundaries')).toContain('private.ts');
  });

  it('reuses the boundary rule against importing cloud-added packages', async () => {
    const { root, dir } = fixture();
    write(
      join(root, '.ape', 'added.json'),
      JSON.stringify({ cloud: { package: '@acme/cloud', path: 'packages/cloud' } }),
    );
    write(join(dir, 'src', 'reach.ts'), "import { value } from '@acme/cloud';");
    expect(await failure(dir, 'boundaries')).toContain('product never imports');
  });

  it('checks places against the product grant instead of granting more implicitly', async () => {
    const place = { host: 'api.example.com', who: 'Example', fields: ['email'] };
    const { root, dir, product } = fixture({
      extension: { reads: [], hosts: [place.host], places: [place] },
    });
    const extensions = {
      box: { package: '@acme/box', reads: [], hosts: [place.host], places: [] },
    };
    write(
      join(root, 'src', 'app.ts'),
      `export default ${JSON.stringify({ product: { ...product, extensions }, modules: [] })};`,
    );
    expect(await failure(dir, 'contract')).toContain('places');
  });

  it('reports compiled-only extraction as not yet instead of a pass', async () => {
    const { dir, pkg, manifest } = fixture();
    write(
      join(dir, 'package.json'),
      JSON.stringify({ ...pkg, exports: { '.': './dist/server.js' } }),
    );
    write(join(dir, 'dist', 'server.js'), `export default ${JSON.stringify(manifest)};`);
    rmSync(join(dir, 'src', 'server.ts'));
    const result = await compatible(dir);
    expect(result).toMatchObject({ ok: true, complete: false });
    expect(result.checks.find((c) => c.id === 'strings')).toEqual({
      id: 'strings',
      ok: false,
      problems: [],
      notYet: true,
    });
  });

  it('does not count testing helpers as test files', async () => {
    const { dir } = fixture();
    rmSync(join(dir, 'src', 'box.test.ts'));
    write(join(dir, 'src', 'testing.ts'), 'export const helper = 1;');
    expect(await failure(dir, 'tests')).toContain('test');
  });

  it('reuses sensitive entity marks and privacy checks', async () => {
    const { dir, manifest } = fixture({
      entities: [{ meta: { tableName: 'box_people', className: 'CompatiblePerson' } }],
    });
    write(
      join(dir, 'src', 'server.ts'),
      `import { markSensitive } from '@buffcore/db';\nmarkSensitive('CompatiblePerson', { email: 'contact' });\nexport default ${JSON.stringify(manifest)};`,
    );
    expect(await failure(dir, 'contract')).toContain('contact');
    expect(marksFor('CompatiblePerson')).toEqual({});
    expect(await failure(dir, 'contract')).toContain('onExportAccount');
  });

  it('reuses place and host checks', async () => {
    const { dir } = fixture({
      extension: {
        reads: ['contact'],
        hosts: [],
        places: [{ host: 'api.example.com', who: 'Example', fields: ['email'] }],
      },
    });
    expect(await failure(dir, 'contract')).toContain("isn't in its hosts");
  });

  it.each([undefined, { reads: [], hosts: [] }])(
    'never counts data as passed for a module or extension (%j)',
    async (extension) => {
      const { dir } = fixture({ extension });
      const result = await compatible(dir);
      expect(result.ok).toBe(true);
      expect(result.complete).toBe(false);
      expect(result.checks.find((c) => c.id === 'data')).toEqual({
        id: 'data',
        ok: false,
        problems: [],
        notYet: true,
      });
    },
  );

  it('reports unavailable boundaries without refusing a standalone package', async () => {
    const { dir } = fixture();
    vi.spyOn(project, 'findRoot').mockImplementation(() => {
      throw new Error('No product composition');
    });
    const result = await compatible(dir);
    expect(result).toMatchObject({ ok: true, complete: false });
    expect(result.checks.find((c) => c.id === 'boundaries')).toEqual({
      id: 'boundaries',
      ok: false,
      problems: [],
      notYet: true,
    });
  });

  it('reuses translation and placeholder findings', async () => {
    const { dir } = fixture({
      catalog: { en: { 'box.ok': 'Hi {name}' }, es: { 'box.ok': 'Hola {nombre}' } },
    });
    expect(await failure(dir, 'strings')).toContain('placeholders es box.ok');
  });

  it('reuses extraction to find a used but undefined key', async () => {
    const { dir } = fixture();
    write(join(dir, 'src', 'copy.ts'), "const label = t('box.unknown');");
    expect(await failure(dir, 'strings')).toContain('missing en box.unknown');
  });

  it('checks screen catalogs as well as the server catalog', async () => {
    const { dir } = fixture();
    write(join(dir, 'src', 'admin', 'en.ts'), "export default {\n 'box.screen': 'Screen',\n};");
    expect(await failure(dir, 'strings')).toContain('missing es box.screen');
  });

  it.each(['script', 'files'])('requires test %s', async (missing) => {
    const { dir, pkg } = fixture();
    if (missing === 'script')
      write(join(dir, 'package.json'), JSON.stringify({ ...pkg, scripts: {} }));
    else rmSync(join(dir, 'src', 'box.test.ts'));
    expect(await failure(dir, 'tests')).toContain('test');
  });
});

describe('the command and callers', { timeout: 30_000 }, () => {
  it('skips a published core module without tests and never reports its checks as passed', async () => {
    const { root } = composedFixture();
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(undefined, { json: true }, root);
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0]))).toEqual({
      ok: true,
      complete: true,
      checks: [{ id: 'places', ok: true, problems: [] }],
      skipped: ['core'],
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await checkCompatible(undefined, {}, root);
    expect(process.exitCode).toBe(0);
    expect(log.mock.calls).toEqual([['core: skipped (dependency package)'], ['places: passed']]);
  });

  it('still fails the product own module without tests and attributes the problem to it', async () => {
    const { root } = composedFixture(true);
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(undefined, { json: true }, root);
    expect(process.exitCode).toBe(1);
    const result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(result.skipped).toEqual(['core']);
    expect(result.checks.find((c: { id: string }) => c.id === 'tests')).toMatchObject({
      ok: false,
      problems: [expect.stringMatching(/^own: Provide test files/)],
    });
  });

  it('lists a published extension as skipped, without requiring its unpublished tests', async () => {
    const { root, product } = composedFixture();
    const dir = join(root, 'node_modules', '@acme', 'remote');
    write(
      join(dir, 'package.json'),
      JSON.stringify({
        name: '@acme/remote',
        type: 'module',
        exports: { '.': './dist/server.js' },
      }),
    );
    write(
      join(dir, 'dist', 'server.js'),
      "const defineExtension = (m) => ({ ...m, extension: { reads: [], hosts: [] } });\nexport default defineExtension({ key: 'remote', description: 'Published remote extension.' });",
    );
    write(
      join(root, 'src', 'app.ts'),
      `import core from '../node_modules/@buffcore/modules/dist/index.js';\nimport remote from '../node_modules/@acme/remote/dist/server.js';\nexport default { product: ${JSON.stringify({ ...product, extensions: { remote: { package: '@acme/remote', reads: [], hosts: [] } } })}, modules: [core, remote] };`,
    );
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(undefined, { json: true }, root);
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0]))).toEqual({
      ok: true,
      complete: true,
      checks: [{ id: 'places', ok: true, problems: [] }],
      skipped: ['core', 'remote'],
    });
  });

  it.each(['npm', 'tar'])(
    'reports an unavailable %s preflight with exit 2 and no install',
    async (tool) => {
      const f = packedFixture();
      const packing = vi.mocked(execFileSync).getMockImplementation();
      vi.mocked(execFileSync).mockImplementation((file, args, options) => {
        if (file === tool || (tool === 'npm' && file.toLowerCase().endsWith('cmd.exe'))) {
          expect(options).toMatchObject({ stdio: 'pipe' });
          throw new Error('offline command failure and stack must not be exposed');
        }
        if (!packing) throw new Error('No fixture packing implementation');
        return packing(file, args, options);
      });
      await expect(add('@acme/box@1.0.0', { yes: true }, f.steps, f.root)).rejects.toMatchObject({
        exitCode: 2,
        message: `Could not check @acme/box: ${tool} failed. Nothing was installed.`,
      });
      expect(f.install).not.toHaveBeenCalled();
      expect(existsSync(join(f.api, 'src', 'extensions.gen.ts'))).toBe(false);
      expect(
        (await import('node:fs'))
          .readdirSync(f.api)
          .some((name) => name.startsWith('.ape-compatible-')),
      ).toBe(false);
    },
  );

  it('the CLI prints a friendly preflight error and exits 2 without a stack', () => {
    const { root } = fixture();
    const bin = join(root, 'bin');
    const npm = join(bin, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    write(
      npm,
      process.platform === 'win32'
        ? '@echo off\r\necho fixture offline >&2\r\nexit /b 7\r\n'
        : '#!/bin/sh\nprintf "fixture offline\\n" >&2\nexit 7\n',
    );
    chmodSync(npm, 0o755);
    const child = native.spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL('../bin/ape.mjs', import.meta.url)),
        'add',
        '@buffcore/offline@0.8.0',
        '--yes',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          APE_ENV: 'development',
          APE_AI_MODE: 'fixture',
          DATABASE_URL: 'postgres://buffcore:buffcore-dev@localhost:4332/buffcore_ao8',
          REDIS_URL: 'redis://localhost:4379',
          APE_AUTH_SECRET: 'test-only-auth-secret-0123456789abcdef',
          APE_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
        },
      },
    );
    expect(child.status).toBe(2);
    expect(child.stdout).toBe('');
    expect(child.stderr.trim()).toBe(
      'Could not check @buffcore/offline: npm failed. Nothing was installed.',
    );
    expect(read(join(root, 'package.json'))).toBe('{"name":"demo","type":"module"}');
  }, 40_000);
  it('refuses an incompatible packed release without installing or leaving staging files', async () => {
    const f = packedFixture(true);
    const before = read(join(f.api, 'package.json'));
    await expect(add('@acme/box@1.0.0', { yes: true }, f.steps, f.root)).rejects.toThrow('tests:');
    expect(f.install).not.toHaveBeenCalled();
    expect(f.extract).toHaveBeenCalledOnce();
    expect(read(join(f.api, 'package.json'))).toBe(before);
    expect(existsSync(join(f.api, 'node_modules'))).toBe(false);
    expect(
      (await import('node:fs'))
        .readdirSync(f.api)
        .some((name) => name.startsWith('.ape-compatible-')),
    ).toBe(false);
  });

  it('checks catalog integrity before extracting or executing a release', async () => {
    const f = packedFixture();
    const version = f.catalog.extensions['@acme/box']?.versions['1.0.0'];
    expect(version).toBeDefined();
    if (version) version.integrity = 'sha512-wrong';
    await expect(add('@acme/box@1.0.0', { yes: true }, f.steps, f.root)).rejects.toThrow(
      'integrity',
    );
    expect(f.extract).not.toHaveBeenCalled();
    expect(f.install).not.toHaveBeenCalled();
  });

  it('prints the JSON shape through the registered subcommand with exit 0', async () => {
    const { dir } = fixture();
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const program = new Command();
    addCheckCommand(program);
    await program.parseAsync(['check', 'compatible', dir, '--json'], { from: 'user' });
    expect(process.exitCode).toBe(0);
    const result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(Object.keys(result)).toEqual(['ok', 'complete', 'checks', 'extraction']);
    expect(result.complete).toBe(false);
    expect(result.checks).toHaveLength(6);
    expect(result.checks[0]).toEqual({ id: 'contract', ok: true, problems: [] });
  });

  it('returns exit 0 with incomplete and notYet in JSON when there are no problems', async () => {
    const { dir } = fixture({ extension: undefined });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(dir, { json: true });
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: true,
      complete: false,
    });
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0])).checks).toContainEqual({
      id: 'data',
      ok: false,
      problems: [],
      notYet: true,
    });
  });

  it('returns exit 2 when it cannot read a package', async () => {
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(join(work, 'absent'), { json: true });
    expect(process.exitCode).toBe(2);
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: false,
      error: expect.any(String),
    });
  });

  it('prints readable problems and returns exit 1', async () => {
    const { dir } = fixture({ extension: undefined, requires: { buffcore: '>=99.0.0' } });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkCompatible(dir, {});
    expect(process.exitCode).toBe(1);
    expect(log.mock.calls).toContainEqual(['data: not yet']);
  });

  it('prints not yet without failing the text command', async () => {
    const { dir } = fixture({ extension: undefined });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkCompatible(dir, {});
    expect(process.exitCode).toBe(0);
    expect(log.mock.calls).toContainEqual(['data: not yet']);
    expect(errors).not.toHaveBeenCalled();
  });

  it('does not fail CI for incomplete checks in the default composition', async () => {
    const { root, manifest, product } = fixture({ extension: undefined });
    write(
      join(root, 'src', 'app.ts'),
      `const defineModule = (m) => m;\nconst box = defineModule(${JSON.stringify(manifest).replace('"key":"box"', "key: 'box'")});\nexport default { product: ${JSON.stringify(product)}, modules: [box] };`,
    );
    write(join(root, 'src', 'box.test.ts'), '');
    write(join(root, 'package.json'), '{"type":"module","scripts":{"test":"vitest run"}}');
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(undefined, { json: true }, root);
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(String(output.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: true,
      complete: false,
      checks: expect.arrayContaining([{ id: 'data', ok: false, problems: [], notYet: true }]),
    });
  });

  it('returns exit 1 for real problems even alongside not yet', async () => {
    const { dir } = fixture({ extension: undefined, requires: { buffcore: '>=99.0.0' } });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(dir, { json: true });
    expect(process.exitCode).toBe(1);
    const result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(result).toMatchObject({ ok: false, complete: false });
    expect(
      result.checks.find((c: { id: string }) => c.id === 'contract').problems,
    ).not.toHaveLength(0);
  });

  it('checks the default composition, naming problems by module', async () => {
    const { root, dir, manifest, product } = fixture();
    write(
      join(root, 'src', 'app.ts'),
      `const defineModule = (m) => m;\nconst box = defineModule(${JSON.stringify(manifest).replace('"key":"box"', "key: 'box'")});\nexport default { product: ${JSON.stringify(product)}, modules: [box] };`,
    );
    // Keep its tests and manifest in the same folder the inventory locates.
    write(join(root, 'src', 'box.test.ts'), '');
    write(join(root, 'package.json'), '{"type":"module","scripts":{"test":"vitest run"}}');
    write(join(root, 'src', 'copy.ts'), "const label = t('box.absent');");
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(undefined, { json: true }, root);
    const result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(result.checks.find((c: { id: string }) => c.id === 'strings').problems).toContain(
      'box: missing en box.absent',
    );
    expect(existsSync(join(dir, 'package.json'))).toBe(true);
  });

  it('ape add refuses an incompatible local package before any install or write', async () => {
    const { root, dir, pkg } = fixture();
    write(join(dir, 'package.json'), JSON.stringify({ ...pkg, scripts: {} }));
    const api = join(root, 'apps', 'api');
    write(
      join(api, 'package.json'),
      '{"name":"demo-api","dependencies":{"@buffcore/server":"0.7.4"}}',
    );
    const before = [read(join(api, 'package.json')), read(join(root, 'buffcore.config.ts'))];
    const install = vi.fn();
    const migrate = vi.fn();
    const steps = {
      install,
      migrate,
      refuseWhileDev: vi.fn(),
      log: vi.fn(),
      interactive: false,
    } as unknown as Steps;
    await expect(add(dir, { yes: true }, steps, root)).rejects.toThrow('tests:');
    expect(install).not.toHaveBeenCalled();
    expect(migrate).not.toHaveBeenCalled();
    expect([read(join(api, 'package.json')), read(join(root, 'buffcore.config.ts'))]).toEqual(
      before,
    );
    expect(existsSync(join(api, 'src', 'extensions.gen.ts'))).toBe(false);
  });

  it.each([false, true])(
    'ape add installs a package without problems (compiled only: %j)',
    async (compiled) => {
      const { root, dir, pkg, manifest } = fixture();
      if (compiled) {
        write(
          join(dir, 'package.json'),
          JSON.stringify({ ...pkg, exports: { '.': './server.js' } }),
        );
        write(join(dir, 'server.js'), `export default ${JSON.stringify(manifest)};`);
        rmSync(join(dir, 'src', 'server.ts'));
      }
      expect(await compatible(dir)).toMatchObject({ ok: true, complete: false });
      const api = join(root, 'apps', 'api');
      write(
        join(api, 'package.json'),
        '{"name":"demo-api","dependencies":{"@buffcore/server":"0.7.4"}}',
      );
      write(join(api, 'src', 'app.ts'), "import { extensions } from './extensions.gen.ts';");
      // Compatibility reads the API composition before the extension is installed.
      write(
        join(api, 'src', 'app.ts'),
        `const extensions = [];\nexport default ${JSON.stringify({ product: { name: 'demo', buffcore: '0.7.4', platforms: ['web'], locales: ['en', 'es'], features: [] }, modules: [] })};\n// extensions.gen.ts`,
      );
      const install = vi.fn();
      const migrate = vi.fn();
      const steps = {
        install,
        migrate,
        refuseWhileDev: vi.fn(),
        log: vi.fn(),
        interactive: false,
      } as unknown as Steps;
      await add(dir, { yes: true }, steps, root);
      expect(install).toHaveBeenCalledOnce();
      expect(migrate).toHaveBeenCalledOnce();
      expect(read(join(root, 'buffcore.config.ts'))).toContain('@acme/box');
      expect(existsSync(join(api, 'src', 'extensions.gen.ts'))).toBe(true);
    },
  );

  it('catalog sign --check refuses before reading a key or overwriting output', async () => {
    const good = fixture();
    const bad = fixture({ requires: { buffcore: '>=99.0.0' } });
    const out = join(work, 'refused.json');
    write(out, 'keep this');
    const program = new Command();
    addCatalogCommands(program);
    await expect(
      program.parseAsync(
        [
          'catalog',
          'sign',
          'missing-catalog.json',
          '--key',
          'missing-key.pem',
          '--out',
          out,
          '--check',
          good.dir,
          bad.dir,
        ],
        { from: 'user' },
      ),
    ).rejects.toThrow('contract:');
    expect(read(out)).toBe('keep this');
  });

  it.each([false, true])(
    'signs packages without problems (ordinary module: %j)',
    async (incomplete) => {
      const good = fixture(incomplete ? { extension: undefined } : {});
      expect(await compatible(good.dir)).toMatchObject({ ok: true, complete: false });
      const { privateKey } = generateKeyPairSync('ed25519');
      const key = join(work, 'fixture-signing.pem');
      write(key, privateKey.export({ type: 'pkcs8', format: 'pem' }) as string);
      const catalog = join(work, 'catalog.json');
      write(
        catalog,
        JSON.stringify({ format: 1, signedAt: new Date().toISOString(), extensions: {} }),
      );
      const out = join(work, 'signed.json');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await reviewAndSign(catalog, { key, out, check: [good.dir] });
      expect(JSON.parse(read(out))).toMatchObject({
        body: expect.any(String),
        signature: expect.any(String),
      });
    },
  );
});
