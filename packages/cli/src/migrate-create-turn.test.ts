import { type ChildProcess, execFile } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve, toNamespacedPath } from 'node:path';
import { promisify } from 'node:util';
import { createTestDatabase, testService } from '@buffcore/db/testing';
import { afterAll, expect, it, vi } from 'vitest';
import { defaultMergeTools, locked } from './commands/change-merge.ts';
import { generateTurnSql } from './commands/migrate-create-database.ts';
import { migrationRoute } from './commands/migrate-create-protocol.ts';
import { startCodingTurn } from './commands/ui/chat/launch-input.ts';
import { writeTurnMigration } from './commands/ui/chat/migration-file.ts';
import { TurnMigrations } from './commands/ui/chat/migration-turn.ts';
import { migrationFolder, migrationWorktree } from './commands/ui/chat/migration-worktree.ts';
import { agentStart, turnEnvironment } from './commands/ui/chat/process.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

const run = promisify(execFile);
const cli = resolve('bin/ape.mjs');
const fixtureSecret = 'f64b-private-dotenv-fixture';
const change = 'C-123';
const otherChange = 'C-124';
const folder = 'src/modules/pets/migrations';
const generated = `${folder}/0002-pet-label.ts`;
const browserToken = 'f64b-browser-token';
const testEnv = { SystemRoot: process.env.SystemRoot, LC_ALL: 'en' };
const noTarget = {
  names: [],
  wildcard: [],
  namespaces: [],
  tables: [],
  enums: {},
  views: [],
};

const command = (cwd: string, ...args: string[]) =>
  run(process.execPath, [cli, 'migrate', ...args], { cwd, env: testEnv, windowsHide: true });
const failedCommand = (error: { code: number; stdout: string; stderr: string }) => ({
  code: error.code,
  stdout: error.stdout,
  stderr: error.stderr,
});

afterAll(clearProducts);

function fixture(url: string) {
  const root = product('guide');
  put(root, '.gitignore', '.ape/\n.env\n');
  put(root, 'package.json', '{"name":"migration-fixture","type":"module"}\n');
  put(
    root,
    'buffcore.config.ts',
    `
    import { defineProduct } from '@buffcore/config';
    export default defineProduct({ name: 'migration-fixture', buffcore: '0.8.25', platforms: ['web'], locales: ['en', 'es'], features: [] });
  `,
  );
  put(
    root,
    'src/app.ts',
    `
    import { existsSync } from 'node:fs';
    import { buffcoreModules } from '@buffcore/modules';
    import { defineApp } from '@buffcore/server';
    import config from '../buffcore.config.ts';
    import pets from './modules/pets/manifest.ts';
    if (process.env.APE_MIGRATION_TURN && (process.env.DATABASE_URL || process.env.F64B_PRIVATE_FIXTURE || existsSync('.env')))
      throw new Error('Product environment reached the turn');
    export default defineApp({ product: config, modules: [...buffcoreModules(config), ...(process.env.APE_ENV === 'test' ? [pets] : [])] });
  `,
  );
  put(
    root,
    'src/modules/pets/manifest.ts',
    `
    import { defineEntity, p } from '@buffcore/db';
    import { defineModule } from '@buffcore/server';
    import { migrations } from './migrations/index.ts';
    const Pet = defineEntity({name: 'Pet', tableName: 'pets', properties: {id: p.integer().primary(), label: p.text().nullable()}});
    export default defineModule({ key: 'pets', scope: 'app', entities: [Pet], migrations });
  `,
  );
  put(
    root,
    `${folder}/0001-init.ts`,
    `
    import { defineMigration } from '@buffcore/db';
    export default defineMigration({ name: '0001-init', up: 'create table "pets" ("id" serial primary key);', down: 'drop table "pets";' });
  `,
  );
  put(
    root,
    `${folder}/index.ts`,
    `import init from './0001-init.ts';\nexport const migrations = [init];\n`,
  );
  commit(root);
  put(
    root,
    '.env',
    [
      `DATABASE_URL=${url}`,
      `REDIS_URL=${testService('REDIS_URL')}`,
      'APE_ENV=test',
      `APE_AUTH_SECRET=${'fixture-'.repeat(5)}`,
      `APE_ENCRYPTION_KEY=${Buffer.alloc(32, 1).toString('base64')}`,
      `F64B_PRIVATE_FIXTURE=${fixtureSecret}`,
    ].join('\n'),
  );
  const tree = join(root, '.ape', 'worktrees', change);
  const other = join(root, '.ape', 'worktrees', otherChange);
  git(root, 'worktree', 'add', '-qb', `change/${change}-pets`, tree);
  git(root, 'worktree', 'add', '-qb', `change/${otherChange}-other`, other);
  return { root, tree, other };
}

async function studio(root: string, url: string) {
  const migrations = new TurnMigrations(root, { APE_ENV: 'test', DATABASE_URL: url });
  const request = vi.spyOn(migrations, 'request');
  const server = createUiServer({
    turnMigrations: migrations,
    token: browserToken,
    product: 'migration-fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  });
  const origin = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  return {
    migrations,
    request,
    origin,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

function request(
  origin: string,
  token: string | undefined,
  body: unknown,
  extra?: Record<string, string>,
) {
  return fetch(`${origin}${migrationRoute}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extra,
    },
    body: JSON.stringify(body),
  });
}

function captured(child: ChildProcess) {
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (part) => {
    stdout += part;
  });
  child.stderr?.on('data', (part) => {
    stderr += part;
  });
  return once(child, 'close').then(([code]) => ({ code, stdout, stderr }));
}

it('runs the connected generator through a real coding launch with sealed dotenv and round-trips its result', async () => {
  const db = await createTestDatabase();
  try {
    const { root, tree } = fixture(db.url);
    const local = await studio(root, db.url);
    try {
      await command(root, 'up');
      await command(root, 'create', 'pets', 'Pet Label');
      expect(existsSync(join(tree, '.env'))).toBe(false);
      const bins = join(product('guide'), 'bins');
      // The real turn launcher starts the CLI as the fixture's harmless Claude executable.
      mkdirSync(bins);
      const executable = join(bins, process.platform === 'win32' ? 'claude.exe' : 'claude');
      if (process.platform === 'win32') copyFileSync(process.execPath, executable);
      else symlinkSync(process.execPath, executable);
      // agentStart deliberately excludes binaries inside the product.
      const start = agentStart(root, {
        ...testEnv,
        PATH: bins,
        DATABASE_URL: db.url,
        F64B_PRIVATE_FIXTURE: fixtureSecret,
      });
      const chat = new ChatStore(root).create({ page: 'work', work: 'coding', change }, 'claude');
      expect(Object.hasOwn(turnEnvironment({ DATABASE_URL: db.url }, tree), 'DATABASE_URL')).toBe(
        false,
      );
      const child = startCodingTurn(
        start,
        {
          program: 'pnpm',
          json: true,
          args: ['exec', 'claude', cli, 'migrate', 'create', 'pets', 'Pet Label'],
        },
        { chat, tree, contained: false, stopped: false, fallback: false, images: [] },
        local.migrations,
      );
      const result = await captured(child);
      expect(result, result.stderr).toMatchObject({ code: 0, stderr: '' });
      expect(result.stdout).toContain(`Wrote ${generated}.`);
      const response = await local.request.mock.results[0]?.value;
      expect(response).toEqual({
        status: 200,
        body: { files: [generated], sentence: result.stdout.trim() },
      });
      expect(JSON.stringify({ result, response })).not.toContain(fixtureSecret);
      expect(JSON.stringify({ result, response })).not.toContain(db.url);
      expect(existsSync(join(tree, '.env'))).toBe(false);

      const source = readFileSync(join(tree, generated), 'utf8');
      expect(source).toBe(readFileSync(join(root, generated), 'utf8'));
      expect(source).toMatch(/up: `alter table "pets" add "label" text null;`/);
      expect(source).toMatch(/down: `alter table "pets" drop column "label";`/);
      put(
        root,
        `${folder}/index.ts`,
        `import init from './0001-init.ts';\nimport label from './0002-pet-label.ts';\nexport const migrations = [init, label];\n`,
      );
      expect((await command(root, 'check')).stdout).toContain(
        '1 pending migration(s): none takes away what the running release reads.',
      );
      expect((await command(root, 'up')).stdout).toContain('pets/0002-pet-label');
      expect((await command(root, 'down')).stdout).toContain('pets/0002-pet-label');
      expect((await command(root, 'up')).stdout).toContain('pets/0002-pet-label');
    } finally {
      await local.close();
    }
  } finally {
    await db.drop();
  }
}, 120_000);

async function downDatabase() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  listener.close();
  await once(listener, 'close');
  if (!address || typeof address === 'string') throw new Error('Missing local port');
  return `postgres://fixture:${fixtureSecret}@127.0.0.1:${address.port}/fixture`;
}

it('refuses other worktrees, links, browser callers, missing or ended credentials and invalid names before writing', async () => {
  const url = await downDatabase();
  const { root, tree, other } = fixture(url);
  const local = await studio(root, url);
  try {
    const grant = local.migrations.launch(change, tree, () => true);
    expect(grant).toBeDefined();
    const token = grant?.proof.split('.')[1];
    const body = {
      root: tree,
      dir: folder,
      module: 'pets',
      name: 'label',
      locale: 'en',
      migrations: [],
      target: noTarget,
    };
    const tryRequest = async (
      auth: string | undefined,
      input: unknown,
      headers?: Record<string, string>,
    ) => {
      const reply = await request(local.origin, auth, input, headers);
      const json = await reply.json();
      expect(json.files).toEqual([]);
      expect(JSON.stringify(json)).not.toContain(fixtureSecret);
      return { status: reply.status, sentence: json.sentence };
    };
    expect(await tryRequest(undefined, body, { 'x-ape-token': browserToken })).toMatchObject({
      status: 403,
      sentence: expect.stringContaining('active coding turn'),
    });
    expect(await tryRequest(token, body, { origin: local.origin })).toMatchObject({ status: 403 });
    expect(await tryRequest(token, { ...body, root })).toMatchObject({
      status: 403,
      sentence: expect.stringContaining('your change'),
    });
    expect(await tryRequest(token, { ...body, root: other })).toMatchObject({ status: 403 });
    expect(await tryRequest(token, { ...body, dir: '../migrations' })).toMatchObject({
      status: 403,
    });
    symlinkSync(join(other, folder), join(tree, 'redirected'), 'junction');
    expect(await tryRequest(token, { ...body, dir: 'redirected/migrations' })).toMatchObject({
      status: 403,
    });
    expect(await tryRequest(token, { ...body, name: '../label' })).toMatchObject({
      status: 400,
      sentence: expect.stringContaining('migration name'),
    });
    await locked(root, change, defaultMergeTools, async () => {
      expect(await tryRequest(token, body)).toMatchObject({
        status: 409,
        sentence: expect.stringContaining('write is in progress'),
      });
    });
    grant?.close();
    expect(await tryRequest(token, body)).toMatchObject({ status: 403 });
    expect(existsSync(join(tree, generated))).toBe(false);
    expect(existsSync(join(other, generated))).toBe(false);
  } finally {
    await local.close();
  }
}, 120_000);

it('checks the worktree again in the process that writes the migration', async () => {
  const { tree, other } = fixture(await downDatabase());
  symlinkSync(other, join(tree, 'redirected'), 'junction');
  await expect(
    writeTurnMigration(
      {
        checkout: tree,
        parts: ['redirected', ...folder.split('/')],
        name: 'Pet Label',
        sql: { up: 'select 1;', down: 'select 2;' },
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow('inside your change’s worktree');
  expect(existsSync(join(other, generated))).toBe(false);
}, 120_000);

it('accepts a different spelling of the registered checkout and refuses a different checkout', async () => {
  const { root, tree, other } = fixture(await downDatabase());
  const alternate = (path: string) => {
    if (process.platform === 'win32') return toNamespacedPath(path);
    const alias = `${path}-alias`;
    symlinkSync(path, alias, 'junction');
    return alias;
  };
  const spelling = alternate(tree);
  expect(spelling).not.toBe(tree);
  await expect(migrationWorktree(root, change, spelling, tree)).resolves.toBe(
    realpathSync.native(tree),
  );
  await expect(migrationWorktree(root, change, tree, spelling)).resolves.toBe(
    realpathSync.native(tree),
  );
  await expect(migrationWorktree(root, change, tree, alternate(other))).resolves.toBeUndefined();
}, 120_000);

it.each([
  '.claude',
  'nested/.CoDeX',
  '.github',
  'nested/.githooks',
  'node_modules',
  'prototype/versions',
  'nested/prototype/versions',
  'plan/agents.md',
  'plan/places.json',
  'package.json',
  'package.yaml',
  'package.json5',
  '.pnpmfile.cjs',
  'pnpm-workspace.yaml',
  '.npmrc',
  'buffcore.config.ts',
  '.mcp.json',
  '.ape/chats',
  '.ape/comments',
])(
  'refuses migration folders under the file-tool denial %s',
  async (path) => {
    const absent = join(process.cwd(), '.ape', 'missing-migration-test-root');
    await expect(migrationFolder(absent, `${path}/migrations`)).rejects.toThrow(
      'inside your change’s worktree',
    );
  },
  120_000,
);

it('keeps the replay error in the connected CLI and uses a fixed sentence in Studio', async () => {
  const url = testService('DATABASE_URL');
  const { root, tree } = fixture(url);
  const replay = `export default { name: '0001-init', up: 'select * from "rules";', down: '' };`;
  put(root, `${folder}/0001-init.ts`, replay);
  put(tree, `${folder}/0001-init.ts`, replay);
  const connected = await command(root, 'create', 'pets', 'label').catch(failedCommand);
  expect(connected).toMatchObject({
    code: 1,
    stderr: expect.stringContaining('relation "rules" does not exist'),
  });

  const local = await studio(root, url);
  try {
    const grant = local.migrations.launch(change, tree, () => true);
    expect(grant).toBeDefined();
    const turn = await run(process.execPath, [cli, 'migrate', 'create', 'pets', 'label'], {
      cwd: tree,
      env: { ...testEnv, APE_MIGRATION_TURN: grant?.proof },
      windowsHide: true,
    }).catch(failedCommand);
    const sentence =
      'Migration generation failed. Check the module’s entities and migrations, then try again.';
    expect(turn).toEqual({ code: 1, stdout: '', stderr: `${sentence}\n` });
    expect(await local.request.mock.results[0]?.value).toEqual({
      status: 503,
      body: { files: [], sentence },
    });
  } finally {
    await local.close();
  }
}, 120_000);

it('replays existing migrations in a role with its login disabled', async () => {
  const migrations = [
    {
      name: '0001-check-role',
      up: `do $$ begin if (select rolcanlogin from pg_roles where rolname = current_user) then raise exception 'scratch role can log in'; end if; end $$;`,
      down: '',
    },
  ];
  await expect(
    generateTurnSql(testService('DATABASE_URL'), 'pets', migrations, noTarget),
  ).resolves.toEqual({ up: '', down: '' });
}, 120_000);

it.each([
  ['en', 'The development database is not running or cannot be reached. Start it and try again.'],
  [
    'es',
    'La base de datos de desarrollo está detenida o no responde. Iníciala y vuelve a intentarlo.',
  ],
])(
  'reports an unavailable database in %s with no dotenv value in replies or Studio logs',
  async (locale, sentence) => {
    const url = await downDatabase();
    const { root, tree } = fixture(url);
    const local = await studio(root, url);
    const logs = ['log', 'info', 'warn', 'error'] as const;
    const spies = logs.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    try {
      const grant = local.migrations.launch(change, tree, () => true);
      expect(grant).toBeDefined();
      const token = grant?.proof.split('.')[1];
      const reply = await request(local.origin, token, {
        root: tree,
        dir: folder,
        module: 'pets',
        name: 'label',
        migrations: [],
        target: noTarget,
        locale,
      });
      expect(reply.status).toBe(503);
      const answer = await reply.json();
      expect(JSON.stringify(answer).includes(fixtureSecret)).toBe(false);
      expect(answer).toEqual({ files: [], sentence });
      const result = await run(process.execPath, [cli, 'migrate', 'create', 'pets', 'label'], {
        cwd: tree,
        env: { ...testEnv, LC_ALL: locale, APE_MIGRATION_TURN: grant?.proof },
        windowsHide: true,
      }).catch(failedCommand);
      expect(result).toEqual({ code: 1, stdout: '', stderr: `${sentence}\n` });
      expect(JSON.stringify({ result, answer })).not.toContain(fixtureSecret);
      expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(fixtureSecret);
      expect(existsSync(join(tree, generated))).toBe(false);
    } finally {
      for (const spy of spies) spy.mockRestore();
      await local.close();
    }
  },
  120_000,
);
