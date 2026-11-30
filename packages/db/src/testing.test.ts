import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MikroORM } from '@mikro-orm/postgresql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOrm } from './orm.ts';
import { createTestDatabase, testService } from './testing.ts';

const adminUrl = process.env.DATABASE_URL as string;
const realClock = Date.now.bind(Date);
const seconds = Math.floor(Date.now() / 1000);
const old = `test_${(seconds - 86_500).toString(36)}_0000000001`;
const fresh = `test_${seconds.toString(36)}_0000000002`;
const catalog = [
  { name: old, connected: false },
  { name: fresh, connected: false },
  { name: 'test_0123456789', connected: false },
  { name: 'test_abcdef0123', connected: true },
  { name: 'test_app_db', connected: false },
  { name: 'test_legacy', connected: false },
  { name: 'test_0123456789\n', connected: false },
  { name: `${old}\n`, connected: false },
  { name: 'test_000000_0000000001', connected: false },
  { name: `test_${(Date.UTC(2025, 11, 31) / 1000).toString(36)}_0000000001`, connected: false },
  { name: `test_${(seconds + 86_400).toString(36)}_0000000001`, connected: false },
  { name: 'test_!!!!!!_0000000001', connected: false },
  { name: `test_${(seconds - 86_500).toString(36)}_000000001`, connected: false },
  { name: `test_${(seconds - 86_500).toString(36)}_00000000001`, connected: false },
  { name: 'test_0_0000000001', connected: false },
  { name: 'test_0000000_0000000001', connected: false },
  { name: 'customer_data', connected: false },
  { name: 'testXlegacy', connected: false },
];

/** A simulated catalog keeps the sweep tests away from other lanes' test databases. */
function mockAdmin(schema = false, connected = false, rows: typeof catalog = catalog) {
  const execute = vi.fn(async (sql: string) => {
    if (schema && sql.startsWith('create database')) {
      throw Object.assign(new Error('no CREATEDB'), { code: '42501' });
    }
    if (sql.includes('from pg_database') || sql.includes('from pg_namespace where')) {
      return schema ? rows.map((row) => ({ ...row, connected })) : rows;
    }
    return [];
  });
  const em = {
    execute,
    fork: () => em,
    transactional: async (run: (tx: unknown) => unknown) => run(em),
  };
  const close = vi.fn();
  const init = vi.spyOn(MikroORM, 'init').mockResolvedValue({ em, close } as never);
  return { execute, close, init };
}

// Run the original module's first sweep against a simulated catalog, never the shared server.
it('sweeps only stale test databases once, preserving fresh and connected legacy databases', async () => {
  const { execute, close, init } = mockAdmin();
  try {
    const first = await createTestDatabase(adminUrl);
    const second = await createTestDatabase(adminUrl);
    expect(close).toHaveBeenCalledTimes(2);
    expect(new URL(first.url).pathname).toMatch(/^\/test_[0-9a-z]{6}_[a-f0-9]{10}$/);
    const drops = execute.mock.calls.map(([sql]) => sql).filter((sql) => sql.startsWith('drop'));
    expect(drops).toEqual([
      `drop database if exists "${old}"`,
      'drop database if exists "test_0123456789"',
    ]);
    expect(execute.mock.calls.filter(([sql]) => sql.includes('from pg_database'))).toHaveLength(1);
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('and not datistemplate and datname <> current_database()'),
    );
    await first.drop();
    await second.drop();
    expect(close).toHaveBeenCalledTimes(4);
  } finally {
    init.mockRestore();
  }
});

it.each([false, true])(
  'sweeps stale schemas conservatively with other connections: %s',
  async (connected) => {
    vi.resetModules();
    const { createTestDatabase: create } = await import('./testing.ts');
    const { execute, init } = mockAdmin(true, connected);
    try {
      const db = await create(adminUrl);
      expect(new URL(db.url).searchParams.get('schema')).toMatch(/^test_[0-9a-z]{6}_[a-f0-9]{10}$/);
      expect(
        execute.mock.calls.map(([sql]) => sql).filter((sql) => sql.startsWith('drop')),
      ).toEqual([
        `drop schema if exists "${old}" cascade`,
        ...(connected
          ? []
          : [
              'drop schema if exists "test_0123456789" cascade',
              'drop schema if exists "test_abcdef0123" cascade',
            ]),
      ]);
      await db.drop();
    } finally {
      init.mockRestore();
    }
  },
);

// A product test that fakes `Date` must not rename its database or age the others by that clock.
it('names and ages databases by the real clock a test cannot fake', async () => {
  vi.resetModules();
  const { createTestDatabase: create } = await import('./testing.ts');
  const faked = Date.UTC(2026, 0, 2) / 1000;
  const named = `test_${faked.toString(36)}_0000000003`;
  const busy = `test_${(faked + 1).toString(36)}_0000000004`;
  const rows = [
    { name: old, connected: false },
    { name: named, connected: false },
    { name: busy, connected: true },
    { name: fresh, connected: false },
  ];
  const { execute, init } = mockAdmin(false, false, rows);
  vi.useFakeTimers();
  vi.setSystemTime(faked * 1000);
  try {
    const db = await create(adminUrl);
    const time = Number.parseInt(new URL(db.url).pathname.split('_')[1] ?? '', 36);
    expect(Math.abs(time - Math.floor(realClock() / 1000))).toBeLessThan(60);
    expect(execute.mock.calls.map(([sql]) => sql).filter((sql) => sql.startsWith('drop'))).toEqual([
      `drop database if exists "${old}"`,
      `drop database if exists "${named}"`,
    ]);
    await db.drop();
  } finally {
    vi.useRealTimers();
    init.mockRestore();
  }
});

it('skips a failed drop and keeps sweeping', async () => {
  vi.resetModules();
  const { createTestDatabase: create } = await import('./testing.ts');
  const { execute, init } = mockAdmin();
  const original = execute.getMockImplementation();
  execute.mockImplementation(async (sql) => {
    if (sql === `drop database if exists "${old}"`) throw new Error('busy');
    return original?.(sql) ?? [];
  });
  try {
    const db = await create(adminUrl);
    expect(execute).toHaveBeenCalledWith('drop database if exists "test_0123456789"');
    await db.drop();
  } finally {
    init.mockRestore();
  }
});

type TestOrm = Awaited<ReturnType<typeof createOrm>>;

function restrictCatalog(orm: TestOrm, names: string[]) {
  const execute = orm.em.execute.bind(orm.em);
  // Keep real connection counts, exposing only this test's names to the sweep.
  vi.spyOn(orm.em, 'execute').mockImplementation((sql, params, ...rest) =>
    typeof sql === 'string' && sql.includes('from pg_database d')
      ? execute(`${sql} and datname in (?, ?, ?, ?)`, names, ...rest)
      : execute(sql, params, ...rest),
  );
}

async function dropCatalog(control: TestOrm, names: string[]) {
  const drops = await Promise.allSettled(
    names.map((name) => control.em.execute(`drop database if exists ${name} with (force)`)),
  );
  for (const drop of drops) if (drop.status === 'rejected') throw drop.reason;
}

async function cleanCatalog(
  control: TestOrm,
  names: string[],
  held?: TestOrm,
  db?: { drop: () => Promise<void> },
) {
  try {
    await held?.close();
    await db?.drop();
  } finally {
    try {
      await dropCatalog(control, names);
    } finally {
      await control.close();
    }
  }
}

// Four real databases made and one dropped: about 6 s on a slow disk, so not the default 5 s.
it('sweeps only its own fixtures from the real database catalog', async () => {
  const control = await createOrm({ url: adminUrl, entities: [] });
  const names = [
    `test_${(seconds - 172_800).toString(36)}_${randomBytes(5).toString('hex')}`,
    `test_${seconds.toString(36)}_${randomBytes(5).toString('hex')}`,
    `test_app_db_${randomBytes(5).toString('hex')}`,
    `test_${randomBytes(5).toString('hex')}`,
  ];
  const made: string[] = [];
  let held: TestOrm | undefined;
  let db: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
  try {
    for (const name of names) {
      await control.em.execute(`create database ${name}`);
      made.push(name);
    }
    const url = new URL(adminUrl);
    url.pathname = `/${names[3]}`;
    held = await createOrm({ url: url.href, entities: [] });
    await held.em.execute('select 1');
    const sweeper = await createOrm({ url: adminUrl, entities: [] });
    restrictCatalog(sweeper, names);
    const init = vi.spyOn(MikroORM, 'init').mockResolvedValueOnce(sweeper);
    try {
      vi.resetModules();
      db = await (await import('./testing.ts')).createTestDatabase(adminUrl);
    } finally {
      init.mockRestore();
    }
    const rows = await control.em.execute<{ datname: string }[]>(
      'select datname from pg_database where datname in (?, ?, ?, ?)',
      names,
    );
    expect(rows.map(({ datname }) => datname).sort()).toEqual(names.slice(1).sort());
  } finally {
    await cleanCatalog(control, made, held, db);
  }
}, 30_000);

describe('test service settings', () => {
  const roots: string[] = [];
  beforeEach(() => {
    vi.stubEnv('APE_CODEX_EXAMPLES', undefined);
    vi.stubEnv('APE_CODEX_EXAMPLES_ROOT', undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function repository(name = 'product') {
    const root = mkdtempSync(join(tmpdir(), 'test-services-'));
    roots.push(root);
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name }));
    vi.stubEnv('DATABASE_URL', undefined);
    return root;
  }

  it('uses a product example from a nested package, then its .env, then the environment', () => {
    const root = repository();
    writeFileSync(
      join(root, '.env.example'),
      'DATABASE_URL=postgres://192.0.2.1/product\nREDIS_URL=redis://192.0.2.2:6379\n',
    );
    const child = join(root, 'apps', 'api');
    mkdirSync(child, { recursive: true });
    vi.stubEnv('REDIS_URL', undefined);
    expect(testService('DATABASE_URL', child)).toBe('postgres://192.0.2.1/product');
    expect(testService('REDIS_URL', child)).toBe('redis://192.0.2.2:6379');
    writeFileSync(join(root, '.env'), 'DATABASE_URL=postgres://192.0.2.3/local\n');
    expect(testService('DATABASE_URL', child)).toBe('postgres://192.0.2.3/local');
    expect(testService('REDIS_URL', child)).toBe('redis://192.0.2.2:6379');
    vi.stubEnv('DATABASE_URL', 'postgres://192.0.2.4/environment');
    expect(testService('DATABASE_URL', child)).toBe('postgres://192.0.2.4/environment');
  });

  it('fails before opening a connection when a product has no settings', async () => {
    const root = repository();
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const init = vi.spyOn(MikroORM, 'init');
    await expect(createTestDatabase()).rejects.toThrow(
      `Set DATABASE_URL in the environment or ${join(root, '.env')}.`,
    );
    expect(init).not.toHaveBeenCalled();
  });

  it('uses the clean example supplied to a Codex turn without reading either original file', () => {
    const root = repository();
    const copy = repository();
    writeFileSync(join(root, '.env'), 'DATABASE_URL=postgres://192.0.2.1/local\n');
    writeFileSync(join(root, '.env.example'), 'DATABASE_URL=postgres://192.0.2.2/original\n');
    writeFileSync(join(copy, '.env.example'), 'DATABASE_URL=postgres://192.0.2.3/copy\n');
    vi.stubEnv('APE_CODEX_EXAMPLES', copy);
    expect(testService('DATABASE_URL', root)).toBe('postgres://192.0.2.3/copy');
    rmSync(join(copy, '.env.example'));
    expect(() => testService('DATABASE_URL', root)).toThrow('DATABASE_URL');
  });

  it('uses the copied example for the workspace chosen by testService', () => {
    const root = repository();
    const copy = repository();
    const nested = join('apps', 'product');
    const product = join(root, nested);
    const from = join(product, 'packages', 'api');
    mkdirSync(from, { recursive: true });
    mkdirSync(join(copy, nested), { recursive: true });
    writeFileSync(join(product, 'pnpm-workspace.yaml'), 'packages: []\n');
    writeFileSync(join(copy, '.env.example'), 'DATABASE_URL=postgres://192.0.2.1/outer\n');
    writeFileSync(join(copy, nested, '.env.example'), 'DATABASE_URL=postgres://192.0.2.2/nested\n');
    vi.stubEnv('APE_CODEX_EXAMPLES', copy);
    vi.stubEnv('APE_CODEX_EXAMPLES_ROOT', root);
    expect(testService('DATABASE_URL', root)).toBe('postgres://192.0.2.1/outer');
    expect(testService('DATABASE_URL', from)).toBe('postgres://192.0.2.2/nested');
    rmSync(join(copy, nested, '.env.example'));
    expect(() => testService('DATABASE_URL', from)).toThrow('DATABASE_URL');
    expect(() => testService('DATABASE_URL', repository())).toThrow('DATABASE_URL');
  });

  it('keeps the dev defaults only in a BuffCore workspace', () => {
    const root = repository('buffcore');
    for (const key of ['REDIS_URL', 'APE_S3_ENDPOINT', 'APE_S3_ACCESS_KEY', 'APE_S3_SECRET_KEY'])
      vi.stubEnv(key, undefined);
    expect(testService('DATABASE_URL', root)).toBe(
      'postgres://buffcore:buffcore-dev@localhost:4332/buffcore',
    );
    expect(testService('REDIS_URL', root)).toBe('redis://localhost:4379');
    expect(testService('APE_S3_ENDPOINT', root)).toBe('http://localhost:4390');
    expect(testService('APE_S3_ACCESS_KEY', root)).toBe('buffcore-dev');
    expect(testService('APE_S3_SECRET_KEY', root)).toBe('buffcore-dev-secret');
    rmSync(join(root, 'pnpm-workspace.yaml'));
    expect(() => testService('DATABASE_URL', root)).toThrow('DATABASE_URL');
  });

  it('uses the product example for the default database connection', async () => {
    const root = repository();
    writeFileSync(join(root, '.env.example'), 'DATABASE_URL=postgres://192.0.2.1/product\n');
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const { init } = mockAdmin();
    const db = await createTestDatabase();
    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({ clientUrl: 'postgres://192.0.2.1/product' }),
    );
    await db.drop();
  });
});

it.each(['citext', 'pg_trgm'])(
  'refuses %s outside public with its extension and schema named',
  async (extension) => {
    const adminUrl =
      process.env.DATABASE_URL ?? 'postgres://buffcore:buffcore-dev@localhost:4332/buffcore';
    const control = await createOrm({ url: adminUrl, entities: [] });
    const db = await createTestDatabase(adminUrl);
    const contents = await createOrm({ url: db.url, entities: [] });
    const role = `role_${randomBytes(8).toString('hex')}`;
    const password = randomBytes(16).toString('hex');
    let isolated: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
    try {
      await control.em.execute(`create role ${role} login password '${password}' nocreatedb`);
      await control.em.execute(
        `alter database ${new URL(db.url).pathname.slice(1)} owner to ${role}`,
      );
      await contents.em.execute('create schema extensions');
      await contents.em.execute(`create extension ${extension} with schema extensions`);
      const url = new URL(db.url);
      url.username = role;
      url.password = password;
      await expect(
        createTestDatabase(url.href).then((made) => {
          isolated = made;
          return made;
        }),
      ).rejects.toThrow(
        `Extension "${extension}" is installed in schema "extensions"; shared-store tests require it in "public".`,
      );
      expect(
        await contents.em.execute("select nspname from pg_namespace where nspname like 'test_%'"),
      ).toEqual([]);
      expect(
        await contents.em.execute(
          'select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = ?',
          [extension],
        ),
      ).toEqual([{ nspname: 'extensions' }]);
    } finally {
      try {
        await isolated?.drop();
      } finally {
        try {
          await contents.close();
        } finally {
          try {
            await db.drop();
          } finally {
            try {
              await control.em.execute(`drop role if exists ${role}`);
            } finally {
              await control.close();
            }
          }
        }
      }
    }
  },
);

it('sets the URL schema on every connection while resolving public extension types', async () => {
  const db = await createTestDatabase();
  const admin = await createOrm({ url: db.url, entities: [] });
  let orm: Awaited<ReturnType<typeof createOrm>> | undefined;
  try {
    await admin.em.execute('create schema isolated');
    await admin.em.execute('create extension citext with schema public');
    const url = new URL(db.url);
    url.searchParams.set('schema', 'isolated');
    orm = await createOrm({ url: url.href, entities: [], poolMax: 3 });
    const { em } = orm;
    const queries = await Promise.all(
      Array.from({ length: 6 }, () =>
        em
          .fork()
          .execute("select current_schema() as schema, 'Hello'::citext = 'hello'::citext as same"),
      ),
    );
    expect(queries).toEqual(Array(6).fill([{ schema: 'isolated', same: true }]));
  } finally {
    await orm?.close();
    await admin.close();
    await db.drop();
  }
});

it('does not fall back for other errors and closes the administration connection', async () => {
  const { MikroORM } = await import('@mikro-orm/postgresql');
  const error = Object.assign(new Error('server unavailable'), { code: '08006' });
  const execute = vi.fn().mockRejectedValue(error);
  const close = vi.fn();
  const init = vi.spyOn(MikroORM, 'init').mockResolvedValue({ em: { execute }, close } as never);
  try {
    await expect(createTestDatabase()).rejects.toBe(error);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    init.mockRestore();
  }
});
