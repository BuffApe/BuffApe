import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';

const templates = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates');
const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** `ape create demo` (with the options) in an empty folder; answers a reader of its files. */
async function made(options: { example?: boolean; platforms?: string }, name = 'demo') {
  const target = await madeIn(options, name);
  return (path: string) =>
    existsSync(join(target, path)) ? readFileSync(join(target, path), 'utf8') : null;
}

async function madeIn(options: { example?: boolean; platforms?: string }, name = 'demo') {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const target = mkdtempSync(join(tmpdir(), 'ape-example-'));
  dirs.push(target);
  vi.spyOn(process, 'cwd').mockReturnValue(target);
  await create(name, { here: true, ...options }, undefined, async () => true);
  return target;
}

/** The product's lint of its API (Biome, with the product's biome.json): the rules it broke. */
function lintApi(dir: string): string[] {
  const biome = createRequire(import.meta.url).resolve('@biomejs/biome/bin/biome', {
    paths: [join(templates, '..', '..', '..')],
  });
  const run = spawnSync(process.execPath, [biome, 'lint', '--vcs-enabled=false', 'apps/api'], {
    cwd: dir,
    encoding: 'utf8',
  });
  const broken = [...`${run.stdout}${run.stderr}`.matchAll(/lint\/\w+\/(\w+)/g)].map(
    (m) => m[1] ?? '',
  );
  expect(run.status === 0).toBe(broken.length === 0);
  return broken;
}

/** Every file under a folder, by its path from that folder. */
function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
}

describe('ape create: app IDs', () => {
  it('makes a valid Android package and iOS bundle ID from a name with dashes', async () => {
    const app = JSON.parse((await made({}, 'acme-2'))('apps/app/app.json') as string).expo;
    // Android: dot-separated segments, each a letter then letters, digits or underscores.
    expect(app.android.package).toMatch(/^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/);
    expect(app.ios.bundleIdentifier).toBe(app.android.package);
    expect(app.slug).toBe('acme-2');
  });
});

describe('ape create: platforms', () => {
  const listed = (config: string | null) => config?.match(/platforms: \[(.*)\]/)?.[1];

  it('lists all three by default and only what --platforms names otherwise', async () => {
    expect(listed((await made({}))('buffcore.config.ts'))).toBe("'web', 'ios', 'android'");
    const web = await made({ platforms: 'web' });
    expect(listed(web('buffcore.config.ts'))).toBe("'web'");
    expect(listed((await made({ platforms: 'android,web' }))('buffcore.config.ts'))).toBe(
      "'web', 'android'",
    );
    // The app and its IDs are the same for every list: nothing is removed, ape enable sets the IDs.
    expect(JSON.parse(web('apps/app/app.json') as string).expo.ios.bundleIdentifier).toBe(
      'com.example.demo',
    );
  }, 120_000);
});

// pnpm hoists nothing to the root, so design/components/ resolves its imports from the root's
// own dependencies (TS2307 for @buffcore/ui otherwise); the same versions as the surfaces' keep
// one copy of each.
describe('ape create: design/components/ imports', () => {
  it("are the root's dependencies, at the app's and the admin's versions", () => {
    const json = (path: string) =>
      JSON.parse(readFileSync(join(templates, 'product', path), 'utf8'));
    const deps = (pkg: { dependencies: object; devDependencies: object }) =>
      ({ ...pkg.dependencies, ...pkg.devDependencies }) as Record<string, string>;
    const root = deps(json('package.json'));
    const surfaces = {
      ...deps(json('apps/admin/package.json')),
      ...deps(json('apps/app/package.json')),
    };
    for (const name of [
      '@buffcore/ui',
      '@buffcore/admin-shell',
      '@buffcore/i18n',
      'react',
      'react-dom',
      'react-native',
      'react-native-svg',
      'react-native-unistyles',
      '@types/react',
    ])
      expect(root[name], name).toBe(surfaces[name]);
  });
});

// Left to Docker, a crowded machine got a /20 of the 192.168 range, which hid the LAN's package registry.
describe("ape create: the services' network", () => {
  it('is a fixed subnet off home and office ranges, one per port block', async () => {
    const compose = (await made({}))('infra/docker/compose.yml') as string;
    expect(compose).toMatch(
      /networks:\n {2}default:\n {4}ipam:\n {6}config:\n {8}- subnet: 198\.18\.44\.0\/24\n/,
    );
  });
});

// `ape i18n check` imports the app's catalog; without "type": "module" Node warns on each run.
describe("ape create: the app's package", () => {
  it('is an ES module: its catalog loads without a warning, its CommonJS configs are .cjs', async () => {
    const target = await madeIn({});
    const app = join(target, 'apps', 'app');
    const load = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(pathToFileURL(join(app, 'src', 'i18n', 'en.ts')).href)})`,
      ],
      { encoding: 'utf8' },
    );
    expect(load.status).toBe(0);
    expect(load.stderr).not.toMatch(/MODULE_TYPELESS_PACKAGE_JSON|Warning/);
    expect(filesIn(app).filter((f) => f.endsWith('.config.js'))).toEqual([]);
    for (const config of ['babel.config.cjs', 'metro.config.cjs'])
      expect(readFileSync(join(app, config), 'utf8')).toContain('module.exports');
  });
});

describe('ape create: development secrets', () => {
  it('generates them into .env only; the committed .env.example holds example values', async () => {
    const read = await made({});
    const value = (file: string, key: string) =>
      read(file)?.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1] as string;
    // What the production check refuses as an example (config's isExampleSecret).
    const isExampleSecret = (v: string) =>
      /development-only/.test(`${v} ${Buffer.from(v, 'base64').toString('latin1')}`);
    for (const key of ['APE_AUTH_SECRET', 'APE_ENCRYPTION_KEY']) {
      expect(isExampleSecret(value('.env.example', key))).toBe(true);
      expect(isExampleSecret(value('.env', key))).toBe(false);
    }
    expect(Buffer.from(value('.env', 'APE_ENCRYPTION_KEY'), 'base64')).toHaveLength(32);
    expect(value('.env', 'APE_AUTH_SECRET').length).toBeGreaterThanOrEqual(32);
  });
});

describe('ape create --example', () => {
  it('adds the tasks module, wired into the composition, the admin and the app', async () => {
    const read = await made({ example: true });
    expect(read('apps/api/src/modules/tasks/manifest.ts')).toContain("key: 'tasks'");
    expect(read('apps/api/src/modules/tasks/migrations/0001-init.ts')).toContain('"tasks"');
    expect(read('apps/api/src/app.ts')).toContain('...extensions,\n    tasks,\n  ],');
    expect(read('apps/admin/src/main.tsx')).toContain('screen: TasksScreen');
    expect(read('apps/app/src/app/tasks.tsx')).toContain('<TasksView');
    // Its files are filled in like the template's.
    expect(read('apps/admin/src/i18n/en.ts')).toContain("demo's admin strings");
  }, 30_000);

  // Production runs the API with plain `node`, which needs every relative import's extension.
  it("passes the API's lint, which refuses a relative import without its extension", async () => {
    const dir = await madeIn({ example: true });
    expect(lintApi(dir)).toEqual([]);
    const routes = join(dir, 'apps', 'api', 'src', 'modules', 'tasks', 'routes.ts');
    writeFileSync(routes, `import './contract';\n${readFileSync(routes, 'utf8')}`);
    expect(lintApi(dir)).toEqual(['useImportExtensions']);
  }, 30_000);

  it('leaves it out without --example', async () => {
    const read = await made({});
    expect(read('apps/api/src/modules/tasks/manifest.ts')).toBeNull();
    expect(read('apps/api/src/app.ts')).toBe(
      readFileSync(join(templates, 'product', 'apps', 'api', 'src', 'app.ts'), 'utf8').replace(
        '{{name}}',
        'demo',
      ),
    );
  }, 30_000);

  // The example replaces some of the template's files with its wired copies: a change to the
  // template's file must reach the copy too. Each copy keeps every import the template's has.
  it("keeps every import of the template's files it replaces", () => {
    const product = new Set(filesIn(join(templates, 'product')));
    const imports = (text: string) => [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1] ?? '');
    const replaced = filesIn(join(templates, 'example')).filter((path) => product.has(path));
    expect(replaced.length).toBeGreaterThan(0);
    for (const path of replaced.filter((p) => /\.tsx?$/.test(p))) {
      const copy = imports(readFileSync(join(templates, 'example', path), 'utf8'));
      const original = imports(readFileSync(join(templates, 'product', path), 'utf8'));
      expect(
        original.filter((spec) => !copy.includes(spec)),
        path,
      ).toEqual([]);
    }
  });
});

describe('ape create --example: the app catalog', () => {
  // --example lays its own app catalog over the product's: it must keep every string the
  // product's screens and scenes use, or the prototype's text check fails on a new app.
  const keys = (en: string | null) =>
    [...(en ?? '').matchAll(/^ {2}'([\w.]+)':/gm)].map((m) => m[1] ?? '');
  it('keeps every key of the plain product, in English and Spanish', async () => {
    const plain = await made({});
    const example = await made({ example: true });
    const en = keys(example('apps/app/src/i18n/en.ts'));
    const es = Object.keys(JSON.parse(example('apps/app/src/i18n/es.json') ?? '{}'));
    const wanted = keys(plain('apps/app/src/i18n/en.ts'));
    expect(wanted.length).toBeGreaterThan(10);
    expect(wanted.filter((key) => !en.includes(key))).toEqual([]);
    expect(wanted.filter((key) => !es.includes(key))).toEqual([]);
  });
});
