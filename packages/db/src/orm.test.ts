import { EventEmitter } from 'node:events';
import { MikroORM } from '@mikro-orm/postgresql';
import { afterEach, assert, describe, expect, it, vi } from 'vitest';
import { discardableTransaction } from './discardable-transaction.ts';
import { createOrm } from './orm.ts';
import { createTestDatabase } from './testing.ts';

const databaseUrl = 'postgres://localhost/buffcore';
const schemaUrl = `${databaseUrl}?schema=tenant%22test`;
const searchPath = '-c search_path="tenant""test",public';

async function captureDriverOptions(
  url: string,
  statementTimeoutMs?: number,
): Promise<Record<string, unknown> | undefined> {
  const init = vi.spyOn(MikroORM, 'init').mockResolvedValue({} as MikroORM);
  await createOrm({ url, entities: [], statementTimeoutMs });
  return init.mock.calls[0]?.[0].driverOptions;
}

async function connectClient() {
  const driverOptions = await captureDriverOptions(databaseUrl, 2500);
  const onPoolCreated = driverOptions?.onPoolCreated;
  assert(typeof onPoolCreated === 'function', 'expected a pool creation hook');

  const pool = Object.assign(new EventEmitter(), { connect: vi.fn() });
  onPoolCreated(pool);
  const release = vi.fn<(broken?: boolean) => void>();
  const client = Object.assign(new EventEmitter(), { release });
  pool.emit('connect', client);
  return { pool, client, release };
}

afterEach(() => vi.restoreAllMocks());

describe('createOrm driver options', () => {
  it.each([2500, 0])('sets the driver deadlines and pool hook with a %i ms timeout', async (ms) => {
    expect(await captureDriverOptions(schemaUrl, ms)).toStrictEqual({
      options: searchPath,
      statement_timeout: ms,
      query_timeout: ms + 1000,
      connectionTimeoutMillis: ms + 1000,
      idle_in_transaction_session_timeout: ms + 1000,
      onPoolCreated: expect.any(Function),
    });
  });

  it('tracks clients and keeps the search path when there is no timeout', async () => {
    expect(await captureDriverOptions(schemaUrl)).toStrictEqual({
      options: searchPath,
      onPoolCreated: expect.any(Function),
    });
  });

  it('tracks clients on the main pool too', async () => {
    expect(await captureDriverOptions(databaseUrl)).toStrictEqual({
      onPoolCreated: expect.any(Function),
    });
  });
});

describe('Postgres pool client retirement', () => {
  it('releases a checked-out client as broken once and ignores its later normal release', async () => {
    const { pool, client, release } = await connectClient();
    pool.emit('acquire', client);

    client.emit('end');
    expect(release).toHaveBeenCalledExactlyOnceWith(true);

    client.release();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does not release a client that ends before its first checkout', async () => {
    const { client, release } = await connectClient();

    client.emit('end');

    expect(release).not.toHaveBeenCalled();
  });

  it('does not release a client that ends after it is returned to the pool', async () => {
    const { pool, client, release } = await connectClient();
    pool.emit('acquire', client);
    pool.emit('release', null, client);

    client.emit('end');

    expect(release).not.toHaveBeenCalled();
  });

  it('discards only the captured checkout and a late discard cannot close its next borrower', async () => {
    const test = await createTestDatabase();
    const orm = await createOrm({ url: test.url, entities: [], poolMax: 1 });
    const pool = await orm.em.getConnection().getNativeClient();
    const backend = 'select pg_backend_pid() as pid';
    try {
      const { stale, first } = await discardableTransaction(orm.em.fork(), async (em, discard) => ({
        stale: discard,
        first: await em.execute(backend),
      }));
      await expect(
        discardableTransaction(orm.em.fork(), async (em, discard) => {
          stale();
          expect(await em.execute(backend)).toEqual(first);
          discard();
          discard();
          await em.execute(backend);
        }),
      ).rejects.toThrow(/not queryable|connection terminated/i);
      expect((await pool.query(backend)).rows).not.toEqual(first);
      await orm.em.fork().transactional(async (em) => {
        await expect(discardableTransaction(em, async () => undefined)).rejects.toThrow(
          'Missing transaction checkout',
        );
        expect(await em.execute('select 1 as ok')).toEqual([{ ok: 1 }]);
      });
    } finally {
      await orm.close();
      await test.drop();
    }
  });
});
