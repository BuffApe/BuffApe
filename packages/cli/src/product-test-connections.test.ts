import { randomBytes } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { createOrm } from '@buffcore/db';
import { testService } from '@buffcore/db/testing';
import { buffcoreModules } from '@buffcore/modules';
import { getAuth } from '@buffcore/modules/identity';
import { createProductTestApp, MINIMAL, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { expect, it, vi } from 'vitest';
import productTemplate from '../templates/product/package.json' with { type: 'json' };
import { databaseWorkers } from '../templates/product/vitest.shared.ts';

const packageSlots = Number(/--concurrency=(\d+)/.exec(productTemplate.scripts.test)?.[1]);

const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

async function openObserver(url: string) {
  const orm = await createOrm({ url, entities: [], poolMax: 1, statementTimeoutMs: 1_000 });
  try {
    await orm.em.execute('select 1');
    return orm;
  } catch (error) {
    await orm.close();
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'ENETUNREACH') return;
    throw error;
  }
}

async function finishAll(work: Promise<unknown>[]) {
  const results = await Promise.allSettled(work);
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
}

it.for([
  { files: 10, appsPerFile: 1 },
  { files: 1, appsPerFile: 4 },
])(
  'bounds Postgres connections with $appsPerFile app(s) per file',
  { timeout: 60_000 },
  async (sample, ctx) => {
    const url = testService('DATABASE_URL');
    const observer = await openObserver(url);
    if (!observer) return ctx.skip('Dev Postgres is unreachable');
    const tag = `product-test-${randomBytes(8).toString('hex')}`;
    vi.stubEnv('PGAPPNAME', tag);
    const connections = () =>
      observer.em.execute<{ datname: string; count: number }[]>(
        'select datname, count(*)::int as count from pg_stat_activity where application_name = ? and pid <> pg_backend_pid() group by datname',
        [tag],
      );
    const apps: TestApp[] = [];
    const appCount = sample.files * sample.appsPerFile;
    try {
      // Boot one at a time in this worker, then keep every app live for the sample.
      const composition = { product, modules: buffcoreModules(product) };
      for (let i = 0; i < appCount; i++) {
        apps.push(await createProductTestApp(composition));
      }
      await finishAll(
        apps.map(async ({ app }) => {
          const { internalAdapter } = await getAuth(app).$context;
          // Run enough queries together to fill both pools. The clients stay idle for the sample.
          await finishAll([
            ...Array.from({ length: 5 }, () => internalAdapter.findUserById(MINIMAL.member.id)),
            ...Array.from({ length: 3 }, () => app.orm.em.fork().execute('select 1')),
          ]);
        }),
      );
      const rows = await connections();
      const peak = rows.reduce((total, row) => total + row.count, 0);
      expect(peak, JSON.stringify(rows)).toBe(appCount * 5);
      expect(packageSlots * databaseWorkers * (peak / sample.files)).toBeLessThan(100);
    } finally {
      try {
        await finishAll(apps.map((app) => app.close()));
        await expect.poll(connections).toEqual([]);
      } finally {
        vi.unstubAllEnvs();
        await observer.close();
      }
    }
  },
);
