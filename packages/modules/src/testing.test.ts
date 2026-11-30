import { randomBytes } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { createOrm } from '@buffcore/db';
import * as databaseTesting from '@buffcore/db/testing';
import { createTestDatabase } from '@buffcore/db/testing';
import { type App, defineApp, defineModule } from '@buffcore/server';
import { createTestApp, testEnv } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getAuth } from './identity/auth.ts';
import { buffcoreModules } from './index.ts';
import { actAs, createProductTestApp, MINIMAL, member, owner, type TestApp } from './testing.ts';

const product = defineProduct({
  name: 'kit',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

type SharedDatabase = {
  url: string;
  contents: Awaited<ReturnType<typeof createOrm>>;
  admin: Awaited<ReturnType<typeof createOrm>>;
  database: string;
  role: string;
};

async function withSharedDatabase(run: (shared: SharedDatabase) => Promise<void>) {
  const adminUrl = testEnv().DATABASE_URL;
  const admin = await createOrm({ url: adminUrl, entities: [] });
  const db = await createTestDatabase(adminUrl);
  const database = new URL(db.url).pathname.slice(1);
  const role = `role_${randomBytes(8).toString('hex')}`;
  const password = randomBytes(16).toString('hex');
  let contents: SharedDatabase['contents'] | undefined;
  try {
    await admin.em.execute(`create role ${role} login password '${password}' nocreatedb`);
    await admin.em.execute(`alter database ${database} owner to ${role}`);
    contents = await createOrm({ url: db.url, entities: [] });
    const url = new URL(db.url);
    url.username = role;
    url.password = password;
    await run({ url: url.href, contents, admin, database, role });
  } finally {
    try {
      await contents?.close();
    } finally {
      try {
        await db.drop();
      } finally {
        try {
          await admin.em.execute(`drop role if exists ${role}`);
        } finally {
          await admin.close();
        }
      }
    }
  }
}

it('drops the shared role even if database cleanup fails', async () => {
  const original = databaseTesting.createTestDatabase;
  const error = new Error('database drop failed');
  const make = vi
    .spyOn(databaseTesting, 'createTestDatabase')
    .mockImplementationOnce(async (url) => {
      const db = await original(url);
      return {
        ...db,
        drop: async () => {
          await db.drop();
          throw error;
        },
      };
    });
  const observer = await createOrm({ url: testEnv().DATABASE_URL, entities: [] });
  let shared: SharedDatabase | undefined;
  try {
    await expect(
      withSharedDatabase(async (value) => {
        shared = value;
      }),
    ).rejects.toBe(error);
    expect(shared).toBeDefined();
    expect(
      await observer.em.execute('select rolname from pg_roles where rolname = ?', [shared?.role]),
    ).toEqual([]);
  } finally {
    make.mockRestore();
    try {
      await shared?.admin.close();
      if (shared) await observer.em.execute(`drop role if exists ${shared.role}`);
    } finally {
      await observer.close();
    }
  }
});

it('isolates two parallel schema apps and keeps public extensions when either closes', async () => {
  await withSharedDatabase(async ({ url, contents, admin, database, role }) => {
    const extensions = () =>
      contents.em.execute(
        "select extname, nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where extname in ('citext', 'pg_trgm') order by extname",
      );
    expect(await extensions()).toEqual([]);
    const composition = defineApp({ product, modules: buffcoreModules(product, {}) });
    const results = await Promise.allSettled(
      Array.from({ length: 2 }, () =>
        createProductTestApp(composition, { env: { DATABASE_URL: url } }),
      ),
    );
    const apps = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    try {
      for (const r of results) if (r.status === 'rejected') throw r.reason;
      const [first, second] = apps;
      if (!first || !second) throw new Error('Both apps must start');
      const testUrl = new URL(first.app.env.DATABASE_URL);
      const schema = testUrl.searchParams.get('schema');
      expect(schema).toMatch(/^test_[0-9a-z]{6}_[a-f0-9]{10}$/);
      expect(schema).not.toBe(new URL(second.app.env.DATABASE_URL).searchParams.get('schema'));
      expect(testUrl.pathname).toBe(new URL(url).pathname);
      const paths = await Promise.all(
        Array.from({ length: 6 }, () => first.app.orm.em.fork().execute('show search_path')),
      );
      expect(paths).toEqual(Array(6).fill([{ search_path: `"${schema}",public` }]));
      expect(await extensions()).toEqual([
        { extname: 'citext', nspname: 'public' },
        { extname: 'pg_trgm', nspname: 'public' },
      ]);
      await first.close();
      apps.shift();
      const response = await second.server.inject({ url: '/v1/me', headers: actAs(member) });
      expect(response.statusCode).toBe(200);
      expect(response.json().user.email).toBe(MINIMAL.member.email);
      const signedIn = await second.server.inject({
        method: 'POST',
        url: '/v1/auth/sign-in/email',
        headers: { origin: 'http://localhost:4302' },
        payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
      });
      expect(signedIn.statusCode).toBe(200);
      expect(
        await admin.em.execute(
          'select datname from pg_database where datdba = (select oid from pg_roles where rolname = ?)',
          [role],
        ),
      ).toEqual([{ datname: database }]);
      await second.close();
      apps.shift();
      expect(await extensions()).toHaveLength(2);
      expect(
        await contents.em.execute("select nspname from pg_namespace where nspname like 'test_%'"),
      ).toEqual([]);
      expect(
        await contents.em.execute("select tablename from pg_tables where schemaname = 'public'"),
      ).toEqual([]);
    } finally {
      await Promise.allSettled(apps.map((app) => app.close()));
    }
  });
}, 30_000);

it.each(['migration', 'seed'])(
  'cleans up schemas and connections after a failed %s',
  async (stage) => {
    await withSharedDatabase(async ({ url, contents, admin, role }) => {
      const error = new Error('seed setup failed');
      const broken = defineModule({
        key: 'broken',
        description: 'A setup that fails.',
        ...(stage === 'migration'
          ? {
              migrations: [
                { name: '0001-broken', up: 'select missing_setup_function();', down: '' },
              ],
            }
          : {
              seeds: {
                minimal: async (_em, context) => {
                  await getAuth(context as App).$context;
                  throw error;
                },
              },
            }),
      });
      const setup =
        stage === 'migration'
          ? createTestApp({ modules: [broken], env: { DATABASE_URL: url } })
          : createProductTestApp(
              defineApp({ product, modules: [...buffcoreModules(product, {}), broken] }),
              { env: { DATABASE_URL: url } },
            );
      await expect(setup).rejects.toThrow(
        stage === 'migration' ? 'missing_setup_function' : error.message,
      );
      expect(
        await contents.em.execute("select nspname from pg_namespace where nspname like 'test_%'"),
      ).toEqual([]);
      await expect
        .poll(() => admin.em.execute('select pid from pg_stat_activity where usename = ?', [role]))
        .toEqual([]);
    });
  },
  30_000,
);

/** The test kit on a product's composition, as a product's own tests use it. */
describe('createProductTestApp', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp(defineApp({ product, modules: buffcoreModules(product, {}) }));
  });
  afterAll(async () => t?.close());

  it('seeds the minimal people, and acts as each through actAs', async () => {
    const me = (headers: Record<string, string>) => t.server.inject({ url: '/v1/me', headers });
    const asMember = (await me(actAs(member))).json();
    expect(asMember.user.email).toBe(MINIMAL.member.email);
    expect(asMember.accounts.map((a: { id: string }) => a.id)).toEqual([MINIMAL.account.id]);
    expect((await me(actAs(owner))).json().operator.roles).toEqual(['owner']);
    expect((await me({})).statusCode).toBe(401);
  });
});
