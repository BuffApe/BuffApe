import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';
import { createTranslator } from './commands/create-steps.ts';
import { filesUnder } from './commands/inventory-files.ts';
import { BUFFCORE_RELEASE } from './version.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const bin = join(repo, 'packages/cli/bin/ape.mjs');
const dirs: string[] = [];
const links: string[] = [];
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  // Unlink the test's junctions first; never recursively remove a folder holding pnpm links.
  for (const link of links.splice(0).reverse()) unlinkSync(link);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'ape-extension-'));
  dirs.push(dir);
  return dir;
}

async function made(
  options: { extension?: boolean; example?: boolean } = { extension: true },
  name = 'demo',
) {
  const dir = folder();
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await create(name, { here: true, ...options });
  return dir;
}

/** Resolve the generated project against this checkout, with no pnpm install or copied dependencies. */
function linkDependencies(dir: string, key = 'demo') {
  const template = JSON.parse(read(dir, `packages/${key}/package.json`));
  const names = [
    ...new Set([
      ...Object.keys(template.dependencies),
      ...Object.keys(template.devDependencies),
      'vitest',
      '@vitest/coverage-v8',
      '@types/node',
      'typescript',
    ]),
  ];
  const link = (name: string, from: string) => {
    const to = join(dir, 'node_modules', name);
    mkdirSync(dirname(to), { recursive: true });
    symlinkSync(realpathSync(from), to, 'junction');
    links.push(to);
  };
  for (const name of names) {
    const candidates = ['packages/feedback', 'packages/cli', '.'].map((pkg) =>
      join(repo, pkg, 'node_modules', name),
    );
    const from = candidates.find(existsSync);
    if (!from) throw new Error(`Missing workspace dependency: ${name}`);
    link(name, from);
  }
  link(`${key}-extension`, join(dir, 'packages', key));
}

function run(args: string[], cwd: string, timeout = 30_000) {
  return spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout,
    env: { ...process.env, APE_AI_MODE: 'fixture' },
  });
}

describe('ape create --extension', () => {
  it('fills every file and filename, with the product version and in-product package rules', async () => {
    const dir = await made();
    const files = filesUnder(dir, ['.git']);
    for (const file of files.filter((f) => f !== '.env')) {
      expect(file, file).not.toContain('{{');
      // JSX object props also contain `{{`; those are not template placeholders.
      expect(read(dir, file), file).not.toMatch(/\{\{\w+\}\}/);
      if (file.startsWith('packages/demo/')) expect(read(dir, file), file).not.toContain('{{');
    }
    for (const file of [
      'src/server.ts',
      'src/entity.ts',
      'src/contract.ts',
      'src/routes.ts',
      'src/privacy.ts',
      'src/migrations/0001-init.ts',
      'src/migrations/index.ts',
      'src/demo.test.ts',
      'src/admin/index.ts',
      'src/admin/DemoView.tsx',
      'src/app/index.ts',
      'src/app/DemoView.tsx',
    ])
      expect(files).toContain(`packages/demo/${file}`);
    const pkg = JSON.parse(read(dir, 'packages/demo/package.json'));
    expect(pkg.name).toBe('demo-extension');
    expect(pkg.publishConfig).toBeUndefined();
    expect(pkg.scripts.build).toBeUndefined();
    for (const deps of [pkg.dependencies, pkg.peerDependencies, pkg.devDependencies]) {
      for (const [name, version] of Object.entries(deps))
        if (name.startsWith('@buffcore/')) expect(version).toBe(BUFFCORE_RELEASE);
    }
    const app = JSON.parse(read(dir, 'apps/app/package.json'));
    for (const name of ['react', 'react-dom'])
      expect(pkg.devDependencies[name]).toBe(app.dependencies[name]);
  });

  it.each([false, true])(
    'grants and composes it on all surfaces, with --example=%s',
    async (example) => {
      const dir = await made({ extension: true, example });
      expect(read(dir, 'buffcore.config.ts')).toContain(
        "demo: { package: 'demo-extension', reads: ['content'], hosts: [] }",
      );
      for (const [surface, subpath] of [
        ['api', ''],
        ['admin', '/admin'],
        ['app', '/app'],
      ]) {
        expect(read(dir, `apps/${surface}/src/extensions.gen.ts`)).toContain(
          `from 'demo-extension${subpath}'`,
        );
        expect(
          JSON.parse(read(dir, `apps/${surface}/package.json`)).dependencies['demo-extension'],
        ).toBe('workspace:*');
        if (surface !== 'api')
          expect(read(dir, `apps/${surface}/src/prototype/views.ts`)).toContain(
            `export { DemoView as DemoViewExtension } from 'demo-extension/${surface}'`,
          );
      }
      expect(read(dir, 'apps/api/src/app.ts')).toContain('...extensions');
      const scenes = read(dir, 'prototype/scenes.ts');
      expect(scenes).toContain("key: 'demo-admin'");
      expect(scenes).toContain("key: 'demo-app'");
      if (example) expect(read(dir, 'apps/api/src/app.ts')).toContain('    tasks,');
      const biome = require.resolve('@biomejs/biome/bin/biome', { paths: [repo] });
      const lint = run(
        [
          biome,
          'lint',
          '--vcs-enabled=false',
          'apps/api',
          'prototype',
          'apps/admin/src/prototype',
          'apps/app/src/prototype',
        ],
        dir,
      );
      expect(lint.status, `${lint.stdout}${lint.stderr}`).toBe(0);
    },
  );

  it.each(['Bad', 'two-words', '1demo', '../escape', 'demo_name', ''])(
    'refuses %j before writing anything',
    async (name) => {
      const dir = folder();
      vi.spyOn(process, 'cwd').mockReturnValue(dir);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await create(name, { extension: true, here: true, json: true });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
        created: null,
        error: expect.stringContaining('lowercase letters and digits'),
      });
      expect(filesUnder(dir)).toEqual([]);
    },
  );

  it('keeps the product and JSON shape unchanged without the flag', async () => {
    const dir = await made({});
    expect(existsSync(join(dir, 'packages/demo'))).toBe(false);
    for (const file of [
      'apps/api/src/app.ts',
      'apps/admin/src/extensions.gen.ts',
      'prototype/scenes.ts',
    ]) {
      const original = read(join(repo, 'packages/cli/templates/product'), file)
        .replaceAll('{{name}}', 'demo')
        .replaceAll('{{block}}', '44');
      expect(read(dir, file)).toBe(original);
    }
  });

  it('refuses --here in an existing product before changing its grants or files', async () => {
    const dir = folder();
    writeFileSync(join(dir, 'buffcore.config.ts'), '// existing product\n');
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    await expect(create('demo', { extension: true, here: true })).rejects.toThrow(
      'new buffcore.config.ts',
    );
    expect(filesUnder(dir)).toEqual(['buffcore.config.ts']);
    expect(read(dir, 'buffcore.config.ts')).toBe('// existing product\n');
  });

  it('names the extension in --help, --json and the normal output; translates its words', async () => {
    const help = run([bin, 'create', '--help'], folder());
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('--extension');
    expect(help.stdout).toContain('extension package');
    const dir = folder();
    const created = run([bin, 'create', 'demo', '--extension', '--json'], dir);
    expect(created.status, created.stderr).toBe(0);
    expect(JSON.parse(created.stdout).extension).toEqual({
      key: 'demo',
      package: 'demo-extension',
      path: 'packages/demo',
    });
    await made();
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain(
      'Extension demo: demo-extension in packages/demo.',
    );
    expect(createTranslator.t('es', 'create.extensionName')).toContain('minúscula');
    expect(createTranslator.t('es', 'create.extensionFlag')).toContain('extensión');
  }, 30_000);

  it.each(['a', 'default', 'home', 'tasks'])(
    'accepts the valid key %s, including a JavaScript keyword',
    async (name) => {
      const dir = await made({ extension: true, example: name === 'tasks' }, name);
      expect(read(dir, `packages/${name}/src/server.ts`)).toContain(`key: '${name}'`);
      expect(read(dir, 'apps/api/src/extensions.gen.ts')).toContain(
        `import extension from '${name}-extension'`,
      );
      const view = `${name.charAt(0).toUpperCase()}${name.slice(1)}View`;
      expect(read(dir, 'apps/app/src/prototype/views.ts')).toContain(
        `export { ${view} as ${view}Extension } from '${name}-extension/app'`,
      );
      expect(read(dir, 'prototype/scenes.ts')).toContain(`view: '${view}Extension'`);
    },
  );

  // The generated package's own tests use the dev stack, as BuffCore's do: Postgres at DATABASE_URL
  // and Redis at REDIS_URL must answer.
  it('passes boundaries and runs the generated package tests and typecheck without installing', async () => {
    const dir = await made();
    linkDependencies(dir);
    const boundaryFile = pathToFileURL(
      join(repo, 'packages/cli/src/commands/check-boundaries.ts'),
    ).href;
    const script = `const { boundaryReaches } = await import(${JSON.stringify(boundaryFile)}); console.log(JSON.stringify(await boundaryReaches(process.cwd())));`;
    const boundaries = run(
      [
        '--import',
        pathToFileURL(require.resolve('tsx/esm')).href,
        '--input-type=module',
        '-e',
        script,
      ],
      dir,
    );
    expect(boundaries.status, boundaries.stderr).toBe(0);
    expect(JSON.parse(boundaries.stdout)).toEqual([]);
    const pkg = join(dir, 'packages/demo');
    const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
    const tests = run([vitest, 'run', '--coverage', '--maxWorkers=1'], pkg, 180_000);
    expect(tests.status, `${tests.stdout}${tests.stderr}`).toBe(0);
    expect(tests.stdout).toContain('8 passed');
    const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin/tsc');
    const types = run([tsc, '-p', 'tsconfig.json'], pkg);
    expect(types.status, `${types.stdout}${types.stderr}`).toBe(0);
  }, 240_000);
});
