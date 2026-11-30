import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrm } from '@buffcore/db';
import { createTestDatabase, testService } from '@buffcore/db/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { afterAll, beforeAll, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url));
const server = fileURLToPath(new URL('../../server', import.meta.url));
const fixtures = mkdtempSync(join(tmpdir(), 'ape-extension-migrations-'));
let db: Awaited<ReturnType<typeof createTestDatabase>>;
let orm: Awaited<ReturnType<typeof createOrm>>;

beforeAll(async () => {
  db = await createTestDatabase();
  orm = await createOrm({ url: db.url, entities: [] });
});
afterAll(async () => {
  await orm?.close();
  await db?.drop();
  rmSync(fixtures, { recursive: true, force: true });
});

function put(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function link(from: string, at: string) {
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(from, at, 'junction');
}

function fixture(name: string, dependencies: Record<string, string> = {}) {
  const root = join(fixtures, name);
  put(join(root, 'package.json'), JSON.stringify({ type: 'module', dependencies }));
  link(server, join(root, 'node_modules/@buffcore/server'));
  put(
    join(root, 'src/app.ts'),
    `
import product from '../buffcore.config.ts';
import { extensions } from './extensions.gen.ts';
export default { product, modules: extensions };
`,
  );
  return root;
}

function grants(root: string, packages: Record<string, string>) {
  const extensions = Object.fromEntries(
    Object.entries(packages).map(([key, name]) => [key, { package: name }]),
  );
  put(
    join(root, 'buffcore.config.ts'),
    `export default ${JSON.stringify(
      {
        name: 'fixture',
        buffcore: BUFFCORE_VERSION,
        platforms: ['web'],
        locales: ['en', 'es'],
        features: [],
        extensions,
      },
      null,
      2,
    )};\n`,
  );
}

function extension(dir: string, name: string, key: string, table: string) {
  put(
    join(dir, 'package.json'),
    JSON.stringify({
      name,
      type: 'module',
      exports: { '.': './index.mjs' },
      scripts: { test: 'vitest run' },
    }),
  );
  put(
    join(dir, 'index.mjs'),
    `export default ${JSON.stringify({
      key,
      scope: 'app',
      description: `Keeps ${key} items.`,
      extension: { reads: [], hosts: [] },
      migrations: [
        { name: '0001-init', up: `create table ${table} (id int)`, down: `drop table ${table}` },
      ],
    })};\n`,
  );
  put(join(dir, 'index.test.mjs'), '');
}

const packageAt = (root: string, name: string) => join(root, 'node_modules', name);
const generatedAt = (root: string) => join(root, 'src/extensions.gen.ts');
const obsolete = "import gone from '@example/gone';\nexport const extensions = [gone];\n";
const commandTimeout = 45_000;

function ape(cwd: string, ...args: string[]) {
  return apeIn('en', cwd, ...args);
}

function apeIn(locale: string, cwd: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: commandTimeout,
    env: {
      ...process.env,
      LC_ALL: locale,
      npm_config_offline: 'true',
      APE_ENV: 'test',
      APE_AUTH_SECRET: 'fixture'.repeat(8),
      APE_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
      DATABASE_URL: db.url,
      REDIS_URL: testService('REDIS_URL'),
    },
  });
  if (result.error) throw result.error;
  return result;
}

async function table(name: string) {
  const [row] = await orm.em
    .fork()
    .execute<{ name: string | null }[]>('select to_regclass(?)::text as name', [name]);
  return row?.name;
}

it('applies the hand-edited grant and the new extension on the first add', {
  timeout: commandTimeout + 5_000,
}, async () => {
  const root = fixture('add', { '@example/extra': 'link:extensions/extra' });
  const extra = join(root, 'extensions/extra');
  extension(extra, '@example/extra', 'extra', 'extra_items');
  link(extra, packageAt(root, '@example/extra'));
  extension(packageAt(root, '@example/renamed'), '@example/renamed', 'renamed', 'renamed_items');
  grants(root, { renamed: '@example/renamed' });
  put(generatedAt(root), obsolete);

  const result = ape(root, 'add', extra, '--yes');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('renamed/0001-init');
  expect(result.stdout).toContain('extra/0001-init');
  expect(result.stdout).not.toContain('Up to date');
  expect(await table('renamed_items')).toBe('renamed_items');
  expect(await table('extra_items')).toBe('extra_items');
  const text = readFileSync(generatedAt(root), 'utf8');
  expect(text).toContain("import renamed from '@example/renamed';");
  expect(text).not.toContain('@example/gone');
});

it('repairs stale imports and migrates only the remaining extension on remove', {
  timeout: commandTimeout + 5_000,
}, async () => {
  const root = fixture('remove');
  extension(packageAt(root, '@example/exit'), '@example/exit', 'exit', 'exit_items');
  extension(packageAt(root, '@example/stay'), '@example/stay', 'stay', 'stay_items');
  grants(root, { exit: '@example/exit', stay: '@example/stay' });
  put(generatedAt(root), obsolete);

  const result = ape(root, 'remove', 'exit');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('stay/0001-init');
  expect(result.stdout).not.toContain('exit/0001-init');
  expect(await table('stay_items')).toBe('stay_items');
  expect(await table('exit_items')).toBeNull();
  const text = readFileSync(generatedAt(root), 'utf8');
  expect(text).toContain("import stay from '@example/stay';");
  expect(text).not.toMatch(/@example\/(gone|exit)/);
});

it('refuses a recorded or declared clash through the migration commands used by deploy', {
  timeout: 120_000,
}, async () => {
  const root = fixture('clash');
  extension(packageAt(root, '@example/first'), '@example/first', 'payments', 'payments_first');
  extension(packageAt(root, '@example/second'), '@example/second', 'payments', 'payments_second');
  const select = (name: string) => {
    grants(root, { payments: name });
    put(
      generatedAt(root),
      `import ext from '${name}';\nimport { addedPackages } from '@buffcore/server';\nexport const extensions = [ext, ...(await addedPackages(import.meta.url))];\n`,
    );
  };
  select('@example/first');
  const applied = ape(root, 'migrate');
  expect(applied.status, applied.stderr).toBe(0);
  expect(await table('payments_first')).toBe('payments_first');
  const message =
    'Migration payments/0001-init is claimed by both @example/first and @example/second.';

  put(
    join(root, '.ape/added.json'),
    JSON.stringify({
      payments: { package: '@example/second', path: 'node_modules/@example/second' },
    }),
  );
  const declared = ape(root, 'migrate', 'check');
  expect(declared.status).toBe(1);
  expect(declared.stderr.trim()).toBe(message);
  rmSync(join(root, '.ape/added.json'));

  select('@example/second');
  const update =
    "update app_migrations set package = '@example/second' where module = 'payments' and package = '@example/first'";
  const recorded = `${message} If it is the same extension under a new name, record the new name: run \`${update}\` on the database; otherwise remove one of the two packages.`;
  const check = ape(root, 'migrate', 'check');
  expect(check.status).toBe(1);
  expect(check.stderr.trim()).toBe(recorded);
  const migrate = ape(root, 'migrate');
  expect(migrate.status).toBe(1);
  expect(migrate.stderr.trim()).toBe(recorded);
  const status = apeIn('es', root, 'migrate', 'status');
  expect(status.status).toBe(1);
  expect(status.stderr.trim()).toBe(
    `La migración payments/0001-init la reclaman tanto @example/first como @example/second. Si es la misma extensión con otro nombre, registra el nuevo nombre: ejecuta \`${update}\` en la base de datos; si no, quita uno de los dos paquetes.`,
  );
  expect(await table('payments_second')).toBeNull();
});

it.each(['add', 'remove'])(
  'shows --no-migrate in ape %s help',
  { timeout: commandTimeout + 5_000 },
  (command) => {
    const help = ape(fixtures, command, '--help');
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain('--no-migrate');
    expect(help.stdout).toContain('run ape migrate when ready');
  },
);

it('passes --no-migrate through both CLI actions', { timeout: 100_000 }, async () => {
  const addRoot = fixture('skip-add', { '@example/skip': 'link:extensions/skip' });
  const dir = join(addRoot, 'extensions/skip');
  extension(dir, '@example/skip', 'skip', 'skipped_items');
  link(dir, packageAt(addRoot, '@example/skip'));
  grants(addRoot, {});
  put(generatedAt(addRoot), obsolete);

  const removeRoot = fixture('skip-remove');
  link(dir, packageAt(removeRoot, '@example/skip'));
  grants(removeRoot, { skip: '@example/skip' });
  put(generatedAt(removeRoot), obsolete);

  const skip = 'Skipped migrations. Run ape migrate to apply them.';
  for (const [root, ...args] of [
    [addRoot, 'add', dir, '--yes', '--no-migrate'],
    [removeRoot, 'remove', 'skip', '--no-migrate'],
  ] as const) {
    const result = ape(root, ...args);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.split(/\r?\n/).filter((line) => line === skip)).toHaveLength(1);
    expect(result.stdout).not.toMatch(/Applied:|Up to date/);
    expect(await table('skipped_items')).toBeNull();
  }
});
