// `ape add`, `ape remove` and `ape export` (F2.6, W4; EXTENSIONS.md) on a made-up product, with
// installing, asking, migrating and the database as fakes: the grant and the generated files
// they write, and what they refuse.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineExtension } from '@buffcore/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { add } from './commands/extension/add.ts';
import { exportProduct } from './commands/extension/export.ts';
import { generated } from './commands/extension/generate.ts';
import { withGrants } from './commands/extension/grants.ts';
import { remove } from './commands/extension/remove.ts';
import type { Steps } from './commands/extension/steps.ts';
import { inventory } from './commands/inventory.ts';

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'development' }),
}));

const work = mkdtempSync(join(tmpdir(), 'ape-extension-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let made = 0;

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const read = (path: string) => readFileSync(path, 'utf8');

const CONFIG = `const defineProduct = (config) => config;

export default defineProduct({
  name: 'demo',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en'],
  features: [],
});
`;

/** A product made by `ape create`, its surfaces reading their generated lists (or not). */
function product({ wired = true } = {}): string {
  const root = join(work, `product-${made++}`);
  write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
  write(join(root, 'buffcore.config.ts'), CONFIG);
  write(join(root, 'package.json'), '{"type":"module"}');
  write(
    join(root, 'src', 'app.ts'),
    "import product from '../buffcore.config.ts';\nexport default { product, modules: [] };\n",
  );
  const reads = wired ? "import { extensions } from './extensions.gen.ts';\n" : '';
  for (const [surface, file] of [
    ['api', 'app.ts'],
    ['admin', 'main.tsx'],
    ['app', 'shell.ts'],
  ]) {
    const dependencies = {
      [`@buffcore/${surface === 'api' ? 'server' : `${surface}-shell`}`]: '0.6.0',
    };
    write(
      join(root, 'apps', surface as string, 'package.json'),
      JSON.stringify({ name: `demo-${surface}`, dependencies }),
    );
    write(join(root, 'apps', surface as string, 'src', file as string), reads);
  }
  return root;
}

/** A folder inside the product's repository, for an extension of its own. */
const inside = (root: string, name = 'box') => join(root, 'extensions', name);

/** An extension's package (by default outside the product): what `defineExtension` returns, as JavaScript. */
function extension(
  name: string,
  manifest: object | null = {},
  dir = join(work, `ext-${made++}`),
): string {
  const exports = { '.': './index.js', './admin': './admin.js', './app': './app.js' };
  write(
    join(dir, 'package.json'),
    JSON.stringify({ name, type: 'module', exports, scripts: { test: 'vitest run' } }),
  );
  const box = {
    key: 'box',
    description: 'Keeps boxes.',
    scope: 'app',
    extension: { reads: ['content'], hosts: ['api.box.example'] },
    entities: [{ meta: { tableName: 'box_items' } }],
    routes: [
      {
        route: {
          method: 'GET',
          path: '/v1/ext/box/items',
          name: 'list_items',
          mcp: true,
          description: 'List boxes without input so the caller can choose one to inspect.',
        },
      },
    ],
    catalog: { en: { 'box.ready': 'Ready' }, es: { 'box.ready': 'Listo' } },
    ...manifest,
  };
  const value = manifest
    ? `{ ...${JSON.stringify(box)}, contributes: [
    { to: 'privacy.onExportAccount', answer: () => [] },
    { to: 'privacy.onDeleteAccount', answer: () => {} },
  ] }`
    : "{ key: 'plain', description: 'A plain BuffCore module.' }";
  write(join(dir, 'index.js'), `export default ${value};\n`);
  write(join(dir, 'index.test.js'), "throw new Error('compatibility must not run tests');");
  return dir;
}

/** Fakes for what touches the outside: install links each `link:` dependency, as pnpm would. */
function fakeSteps(answer = true, tables = { held: [] as string[], reverted: [] as string[] }) {
  const lines: string[] = [];
  const calls = { installs: 0, migrations: 0, tables: [] as string[] };
  const steps: Steps = {
    install(repo) {
      calls.installs++;
      for (const surface of ['api', 'admin', 'app']) {
        const dir = join(repo, 'apps', surface);
        for (const [dep, spec] of Object.entries(
          json(join(dir, 'package.json')).dependencies ?? {},
        )) {
          const link = join(dir, 'node_modules', ...dep.split('/'));
          if (!String(spec).startsWith('link:') || existsSync(link)) continue;
          mkdirSync(dirname(link), { recursive: true });
          symlinkSync(resolve(dir, String(spec).slice(5)), link, 'junction');
        }
      }
    },
    ask: async () => answer,
    migrate: async () => void calls.migrations++,
    tables: async (_root, key, drop) => {
      calls.tables.push(`${key}${drop ? ' drop' : ''}`);
      return drop ? { held: [], reverted: tables.reverted } : tables;
    },
    log: (line) => void lines.push(line),
    refuseWhileDev: () => {},
    interactive: true,
  };
  return { steps, lines, calls };
}

describe('ape add', { timeout: 30_000 }, () => {
  it('rewrites stale imports before compatibility loads the config or the composition', async () => {
    const root = product();
    const config = join(root, 'buffcore.config.ts');
    const file = join(root, 'apps', 'api', 'src', 'extensions.gen.ts');
    write(config, `import './apps/api/src/extensions.gen.ts';\n${CONFIG}`);
    write(
      join(root, 'src', 'app.ts'),
      `import '../apps/api/src/extensions.gen.ts';\nimport product from '../buffcore.config.ts';\nexport default { product, modules: [] };`,
    );
    write(file, "import gone from '@example/gone';\nexport const extensions = [gone];\n");
    const server = join(root, 'node_modules', '@buffcore', 'server');
    write(join(server, 'package.json'), '{"type":"module","exports":"./index.js"}');
    write(join(server, 'index.js'), 'export const addedPackages = async () => [];');
    const dir = extension('@acme/box', {}, inside(root));
    const { steps, calls } = fakeSteps();
    await add(dir, { yes: true }, steps, root);
    const updated = read(file);
    expect(updated).toContain("import box from '@acme/box';");
    expect(updated).not.toContain('@example/gone');
    await add(dir, { yes: true }, steps, root);
    expect(read(file)).toBe(updated);
    expect(calls.migrations).toBe(2);
  });

  it("writes the product's root for a package that answers it, and removes it with the package", async () => {
    const root = product();
    const config = join(root, 'buffcore.config.ts');
    const pages = [{ path: '/' }, { path: '/*' }];
    const dir = extension('@acme/box', { pages }, inside(root));
    const { steps } = fakeSteps();
    const options = { yes: true, migrate: false };
    await add(dir, options, steps, root);
    expect(read(config)).toContain(
      "  // The package that answers the product's root (/); the admin console opens at /app (ape add).\n  root: 'box',\n});",
    );
    await remove('box', options, steps, root);
    expect(read(config)).toBe(CONFIG);
  });

  it('leaves the root as it was when adding its package again fails', async () => {
    const root = product();
    const config = join(root, 'buffcore.config.ts');
    const places = [{ host: 'api.box.example', who: 'Box service', fields: ['email'] }];
    const extension_ = { reads: ['content'], hosts: ['api.box.example'], places };
    const pages = [{ path: '/' }, { path: '/*' }];
    const dir = extension('@acme/box', { pages, extension: extension_ }, inside(root));
    const { steps } = fakeSteps();
    const options = { yes: true, migrate: false };
    await add(dir, options, steps, root);
    const added = read(config);
    expect(added).toContain("root: 'box',");
    // The second time, asking about the places fails after the grants are written.
    const log = steps.log;
    steps.log = (line) => {
      if (line.includes('Flags cannot approve them')) throw new Error('made-up failure');
      log(line);
    };
    await expect(add(dir, options, steps, root)).rejects.toThrow('made-up failure');
    expect(read(config)).toBe(added);
  });

  it('refuses to remove anything while root is not a plain string', async () => {
    const root = product();
    const config = join(root, 'buffcore.config.ts');
    const dir = extension('@acme/box', {}, inside(root));
    const { steps } = fakeSteps();
    const options = { yes: true, migrate: false };
    await add(dir, options, steps, root);
    const text = read(config).replace('features: [],', 'features: [],\n  root: chooseRoot(),');
    write(config, text);
    const generated = join(root, 'apps', 'api', 'src', 'extensions.gen.ts');
    const before = read(generated);
    await expect(remove('box', options, steps, root)).rejects.toThrow(
      'buffcore.config.ts: root must be a plain string',
    );
    expect(read(config)).toBe(text);
    expect(read(generated)).toBe(before);
  });

  it('refuses a package at the root while the product names another', async () => {
    const root = product();
    const config = join(root, 'buffcore.config.ts');
    const text = CONFIG.replace('features: [],', "features: [],\n  root: 'shop',");
    write(config, text);
    const dir = extension('@acme/box', { pages: [{ path: '/*' }] }, inside(root));
    const { steps } = fakeSteps();
    await expect(add(dir, { yes: true, migrate: false }, steps, root)).rejects.toThrow(
      '"shop" answers the product\'s root already (root in buffcore.config.ts): remove it first.',
    );
    expect(read(config)).toBe(text);
  });

  it('skips migration for both commands when given --no-migrate', async () => {
    const root = product();
    const dir = extension('@acme/box', {}, inside(root));
    const { steps, lines, calls } = fakeSteps();
    const options = { yes: true, migrate: false };
    await add(dir, options, steps, root);
    await remove('box', options, steps, root);
    expect(calls.migrations).toBe(0);
    expect(
      lines.filter((line) => line === 'Skipped migrations. Run ape migrate to apply them.'),
    ).toHaveLength(2);
  });

  it('refuses a computed list without changing the config or generated file', async () => {
    const root = product();
    const config = join(root, 'buffcore.config.ts');
    const file = join(root, 'apps', 'api', 'src', 'extensions.gen.ts');
    const text = CONFIG.replace('features: [],', 'features: [], extensions: chooseGrants(),');
    write(config, text);
    write(file, '// Existing list\n');
    const dir = extension('@acme/box', {}, inside(root));
    const { steps, calls } = fakeSteps();
    const message = 'Cannot read extensions in buffcore.config.ts as a literal.';
    await expect(add(dir, { yes: true }, steps, root)).rejects.toThrow(message);
    await expect(remove('box', {}, steps, root)).rejects.toThrow(message);
    expect(read(config)).toBe(text);
    expect(read(file)).toBe('// Existing list\n');
    expect(calls).toEqual({ installs: 0, migrations: 0, tables: [] });
  });
  it('refuses incompatible routes before installing or changing any surface', async () => {
    const root = product();
    const dir = extension(
      '@acme/box',
      { routes: [{ route: { method: 'GET', path: '/v1/ext/box/items', name: 'list_items' } }] },
      inside(root),
    );
    const before = ['api', 'admin', 'app'].map((surface) =>
      read(join(root, 'apps', surface, 'package.json')),
    );
    const { steps, calls } = fakeSteps();
    await expect(add(dir, { yes: true }, steps, root)).rejects.toThrow(
      'doors: box.list_items: no_description',
    );
    expect(calls).toMatchObject({ installs: 0, migrations: 0 });
    expect(read(join(root, 'buffcore.config.ts'))).toBe(CONFIG);
    expect(
      ['api', 'admin', 'app'].map((surface) => read(join(root, 'apps', surface, 'package.json'))),
    ).toEqual(before);
    for (const surface of ['api', 'admin', 'app'])
      expect(existsSync(join(root, 'apps', surface, 'src', 'extensions.gen.ts'))).toBe(false);
  });
  it('shows what it asks for, then writes the grant, the dependencies and the generated lists', async () => {
    const root = product();
    const dir = extension('@acme/box', {}, inside(root));
    const { steps, lines, calls } = fakeSteps();
    await add(dir, {}, steps, root);
    expect(lines.slice(0, 4)).toEqual([
      'box (@acme/box): Keeps boxes.',
      'It asks to:',
      '  hold or receive: content',
      '  call: api.box.example',
    ]);
    expect(read(join(root, 'buffcore.config.ts'))).toContain(
      "  extensions: {\n    box: { package: '@acme/box', reads: ['content'], hosts: ['api.box.example'] },\n  },\n});",
    );
    for (const surface of ['api', 'admin', 'app'])
      expect(json(join(root, 'apps', surface, 'package.json')).dependencies['@acme/box']).toMatch(
        /^link:/,
      );
    expect(read(join(root, 'apps', 'api', 'src', 'extensions.gen.ts'))).toContain(
      "import box from '@acme/box';",
    );
    expect(read(join(root, 'apps', 'admin', 'src', 'extensions.gen.ts'))).toContain(
      "import box from '@acme/box/admin';",
    );
    expect(read(join(root, 'apps', 'app', 'src', 'extensions.gen.ts'))).toContain(
      'export const extensions: AppExtension[] = [box];',
    );
    expect(calls).toMatchObject({ installs: 2, migrations: 1 });
    expect(lines.at(-1)).toContain("export { <Screen> as default } from '@acme/box/app';");
  });

  it("depends on a package of the product's workspace as workspace:*, so a filtered install takes its dependencies", async () => {
    const root = product();
    write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n  - packages/*\n');
    const dir = extension('@acme/box', {}, join(root, 'packages', 'box'));
    await add(dir, { yes: true }, fakeSteps().steps, root);
    for (const surface of ['api', 'admin', 'app'])
      expect(json(join(root, 'apps', surface, 'package.json')).dependencies['@acme/box']).toBe(
        'workspace:*',
      );
  });

  it('refuses while ape dev runs, before changing anything (add and remove)', async () => {
    const root = product();
    const dir = extension('@acme/box', {}, inside(root));
    const config = read(join(root, 'buffcore.config.ts'));
    const { steps, calls } = fakeSteps();
    const running = {
      ...steps,
      refuseWhileDev: (_root: string, what: string) => {
        throw new Error(
          `ape dev is running: stop it first (ape stop), then run ape ${what} again.`,
        );
      },
    };
    await expect(add(dir, { yes: true }, running, root)).rejects.toThrow(/ape add again/);
    await add(dir, { yes: true }, steps, root);
    const added = read(join(root, 'buffcore.config.ts'));
    await expect(remove('box', {}, running, root)).rejects.toThrow(/ape remove again/);
    expect(read(join(root, 'buffcore.config.ts'))).toBe(added);
    expect(added).not.toBe(config);
    expect(calls).toMatchObject({ installs: 2, tables: [] });
  });

  it('changes nothing when the person says no, and refuses when nobody can answer', async () => {
    const root = product();
    const dir = extension('@acme/box', {}, inside(root));
    const no = fakeSteps(false);
    await add(dir, {}, no.steps, root);
    expect(no.lines.at(-1)).toBe('Nothing changed.');
    expect(read(join(root, 'buffcore.config.ts'))).toBe(CONFIG);
    expect(
      json(join(root, 'apps', 'api', 'package.json')).dependencies['@acme/box'],
    ).toBeUndefined();
    const away = fakeSteps();
    await expect(add(dir, {}, { ...away.steps, interactive: false }, root)).rejects.toThrow(
      `Nobody is here to answer: run ape add ${dir} --yes to grant what it asks for.`,
    );
    await add(dir, { yes: true }, { ...away.steps, interactive: false }, root);
    expect(read(join(root, 'buffcore.config.ts'))).toContain("box: { package: '@acme/box'");
  });

  it('refuses a package that is not an extension, and a name while no catalog is named', async () => {
    const root = product();
    await expect(
      add(extension('@acme/plain', null, inside(root, 'plain')), {}, fakeSteps().steps, root),
    ).rejects.toThrow("@acme/plain isn't an extension (made with defineExtension).");
    // Any other name comes from the signed catalog, which a product without one can't install from.
    await expect(add('@acme/elsewhere', {}, fakeSteps().steps, root)).rejects.toThrow(
      'Extensions from outside the repository come only from a signed catalog, and the distribution has none yet: name one in buffcore.config.ts',
    );
  });

  it("says what each surface needs before it migrates, when they don't read their lists", async () => {
    const root = product({ wired: false });
    const { steps, lines, calls } = fakeSteps();
    await add(extension('@acme/box', {}, inside(root)), { yes: true }, steps, root);
    expect(calls.migrations).toBe(0);
    expect(lines.at(-2)).toContain(
      "apps/api/src/app.ts: import { extensions } from './extensions.gen.ts'",
    );
    expect(lines.at(-1)).toBe('and run ape migrate.');
  });
});

describe('ape remove', () => {
  it('refuses while the database holds its tables, and drops them with its own down migrations', async () => {
    const root = product();
    await add(extension('@acme/box', {}, inside(root)), { yes: true }, fakeSteps().steps, root);
    const held = fakeSteps(true, { held: ['box_items'], reverted: ['box/0001-init'] });
    await expect(remove('box', {}, held.steps, root)).rejects.toThrow(
      "The development database still holds box's tables (box_items). Its data goes with its own down migrations: ape remove box --drop-tables (development only), or keep it installed.",
    );
    expect(read(join(root, 'buffcore.config.ts'))).toContain('extensions: {');
    // Its screen's route line is the product's: remove names it, and leaves it to the person.
    write(
      join(root, 'apps', 'app', 'src', 'app', 'box.tsx'),
      "export { BoxScreen as default } from '@acme/box/app';\n",
    );
    execFileSync('git', ['init', '-q'], { cwd: root });
    await remove('@acme/box', { dropTables: true }, held.steps, root);
    expect(held.lines[0]).toBe("Dropped box's tables: reverted box/0001-init.");
    expect(held.lines.at(-1)).toBe(
      'These still import @acme/box; delete them or that import:\n  apps/app/src/app/box.tsx',
    );
    expect(held.calls.migrations).toBe(1);
    expect(read(join(root, 'buffcore.config.ts'))).toBe(CONFIG);
    expect(read(join(root, 'apps', 'api', 'src', 'extensions.gen.ts'))).not.toContain('@acme/box');
    expect(
      json(join(root, 'apps', 'app', 'package.json')).dependencies['@acme/box'],
    ).toBeUndefined();
  });

  it('names what is granted when it is not', async () => {
    await expect(remove('nothing', {}, fakeSteps().steps, product())).rejects.toThrow(
      'No extension "nothing" is granted in buffcore.config.ts (granted: none).',
    );
  });
});

describe('ape export', () => {
  it("drops each added package's tables, the last added first, then the list", async () => {
    const root = product();
    const none = fakeSteps();
    await exportProduct(none.steps, root);
    expect(none.lines).toEqual([
      'Nothing was added from outside the repository: hand it over as it is.',
    ]);
    const list = { one: { package: '@c/one', path: 'x' }, two: { package: '@c/two', path: 'y' } };
    write(join(root, '.ape', 'added.json'), JSON.stringify(list));
    const { steps, lines, calls } = fakeSteps(true, { held: [], reverted: ['two/0001-init'] });
    await exportProduct(steps, root);
    expect(calls.tables).toEqual(['two drop', 'one drop']);
    expect(lines[0]).toBe('two: reverted two/0001-init');
    expect(existsSync(join(root, '.ape', 'added.json'))).toBe(false);
  });
});

describe('ape manifest', () => {
  it('lists an extension as one, with what it reads and calls', () => {
    const box = defineExtension({ key: 'box', description: 'Boxes.', hosts: ['api.box.example'] });
    const product = {
      name: 'demo',
      buffcore: '0.6.0',
      platforms: ['web'],
      locales: ['en'],
      features: [],
      extensions: { box: { package: '@acme/box', hosts: ['api.box.example'] } },
    } as const;
    const listed = inventory({ product, modules: [box] });
    expect(listed.problem).toBeNull();
    expect(listed.modules[0]).toMatchObject({
      key: 'box',
      owner: 'extension',
      extension: { reads: [], hosts: ['api.box.example'] },
    });
  });
});

describe('the grant and the generated lists', () => {
  it('replaces, wraps and removes the extensions block, keeping the rest of the file', () => {
    const one = withGrants(CONFIG, { box: { package: '@acme/box', reads: [], hosts: [] } });
    expect(one).toContain("    box: { package: '@acme/box', reads: [], hosts: [] },\n  },\n});");
    const long = {
      package: '@acme/a-very-long-package-name',
      reads: ['content', 'contact'],
      hosts: ['api.example.com'],
    };
    expect(withGrants(one, { box: long })).toContain(
      "    box: {\n      package: '@acme/a-very-long-package-name',\n      reads: ['content', 'contact'],\n      hosts: ['api.example.com'],\n    },",
    );
    expect(withGrants(one, {})).toBe(CONFIG);
  });

  it('writes the lists as Biome formats them: imports by source, a long list one per line', () => {
    const dir = extension('@zeta/a-rather-long-extension-name');
    const dirs = { calendar: dir, bookings: dir, digest: dir };
    const grants = {
      calendar: { package: '@zeta/calendar' },
      bookings: { package: '@alpha/bookings' },
      digest: { package: 'digest' },
    };
    const api = generated(grants, dirs).api;
    expect(api.indexOf("from '@alpha/")).toBeLessThan(api.indexOf("from '@buffcore/server'"));
    expect(api.indexOf("from '@buffcore/server'")).toBeLessThan(api.indexOf("from '@zeta/"));
    expect(api.indexOf("from '@zeta/")).toBeLessThan(api.indexOf("from 'digest'"));
    expect(api).toContain(
      '= [\n  calendar,\n  bookings,\n  digest,\n  ...(await addedPackages(import.meta.url)),\n];',
    );
  });

  it("ships the template's lists as ape writes them for no extension", () => {
    const templates = join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      'templates',
      'product',
      'apps',
    );
    const empty = generated({}, {});
    for (const surface of ['api', 'admin', 'app'] as const)
      expect(read(join(templates, surface, 'src', 'extensions.gen.ts'))).toBe(empty[surface]);
  });
});
