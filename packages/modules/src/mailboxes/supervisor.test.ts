import { fork } from 'node:child_process';
import { once } from 'node:events';
import { heartbeatKey } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onDeleteAccount } from '../privacy/index.ts';
import { disconnect } from './connect.ts';
import { MailboxConnection } from './entities.ts';
import { counts } from './list.ts';
import { mailboxLine } from './status.ts';
import { startMailboxReader } from './supervisor.ts';
import {
  ACCOUNT,
  type Fixture,
  LOGIN,
  logged,
  OTHER_ACCOUNT,
  PASSWORD,
  start,
} from './test/fixture.ts';
import { FakeImap, factory } from './test/imap.ts';
import { addMailbox, manualWait, stateOf, waitFor, worker } from './test/reader.ts';

describe('the mailbox worker', () => {
  let f: Fixture;

  beforeAll(async () => {
    f = await start();
  });
  beforeEach(async () => {
    await f.sql('truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events');
  });
  afterAll(() => f.close());

  it('row 55: stop cancels a reconciliation blocked by pg_sleep', async () => {
    const held = Promise.withResolvers<void>();
    const blocker = f.t.app.orm.em.fork().transactional(async (em) => {
      await em.execute('lock table mailbox_connection in access exclusive mode');
      held.resolve();
      await em.execute('select pg_sleep(8)');
    });
    await held.promise;
    const run = worker(f);
    try {
      await waitFor(async () => {
        const rows = await f.sql(`select pid from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and query like '%mailbox_connection%'`);
        expect(rows).toHaveLength(1);
      });
      const started = performance.now();
      await run.stop();
      expect(performance.now() - started).toBeLessThan(4500);
      expect(
        await f.sql(`select pid from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and query like '%mailbox_connection%'`),
      ).toEqual([]);
    } finally {
      await run.stop();
      await blocker;
    }
  });

  it('row 49: on reconnect a changed resolver answer is refused before a second client exists', async () => {
    const box = await addMailbox(f);
    const looked: string[] = [];
    const run = worker(f, undefined, {
      resolver: async (host) => {
        looked.push(host);
        return [{ address: looked.length === 1 ? '1.1.1.1' : '127.0.0.1', family: 4 }];
      },
    });
    try {
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({ holder: expect.any(String) }),
      );
      run.clients[0]?.close();
      await waitFor(() => expect(run.retries.asked).toEqual([5000]));
      expect(await stateOf(f, box.id)).toMatchObject({
        state: 'connected',
        reason: 'retrying',
        holder: null,
      });
      expect(await counts(f.ctx())).toMatchObject({ connected: 0 });
      expect(await mailboxLine(f.ctx())).toMatchObject({
        state: 'degraded',
        value: expect.stringContaining('1 retrying'),
      });
      await run.retries.wake();
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({
          state: 'needs_attention',
          reason: 'private',
        }),
      );
      await run.cycle.wake();
      await waitFor(() => expect(run.cycle.asked).toEqual([30_000, 30_000]));
      expect(looked).toEqual(['imap.example.com', 'imap.example.com']);
      expect(run.clients).toHaveLength(1);
      expect(run.retries.asked).toEqual([5000]);
    } finally {
      await run.stop();
    }
  });

  it('row 50: independent worker sessions exclude each other, then a new worker takes the lease', async () => {
    const box = await addMailbox(f);
    const first = worker(f);
    const second = worker(f);
    try {
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({ holder: expect.any(String) }),
      );
      await Promise.all([first.cycle.wake(), second.cycle.wake()]);
      await waitFor(() => expect(first.cycle.asked.length + second.cycle.asked.length).toBe(4));
      expect(first.clients.length + second.clients.length).toBe(1);
      const primary = first.clients.length ? first : second;
      const spare = first.clients.length ? second : first;
      const original = await stateOf(f, box.id);
      await primary.stop();
      expect(primary.clients[0]?.closed).toBe(true);
      expect(await counts(f.ctx())).toMatchObject({ connected: 0 });
      await spare.cycle.wake();
      await waitFor(async () => {
        const current = await stateOf(f, box.id);
        expect(current?.holder).toEqual(expect.any(String));
        expect(current?.holder).not.toBe(original?.holder);
      });
    } finally {
      await Promise.all([first.stop(), second.stop()]);
    }
  });

  it('row 50: the lease also excludes a worker in another Node process', async () => {
    const box = await addMailbox(f);
    const primary = worker(f);
    const app = f.t.app;
    const messages: unknown[] = [];
    const child = fork(new URL('./test/reader-process.ts', import.meta.url), {
      execArgv: ['--import', 'tsx'],
      env: {
        ...process.env,
        DATABASE_URL: app.env.DATABASE_URL,
        APE_REDIS_PREFIX: app.keyPrefix,
      },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    const exit = once(child, 'exit');
    void exit.catch(() => undefined);
    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-2000);
    });
    child.on('message', (message) => messages.push(message));
    try {
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({ holder: expect.any(String) }),
      );
      await vi.waitFor(
        () => {
          expect(child.exitCode, stderr).toBeNull();
          expect(messages).toContain('cycle');
        },
        { timeout: 30_000 },
      );
      child.send('cycle');
      await waitFor(() =>
        expect(messages.filter((message) => message === 'cycle')).toHaveLength(2),
      );
      await expect(
        vi.waitFor(() => expect(messages).toContain('opened'), { timeout: 350 }),
      ).rejects.toThrow();
      await primary.stop();
      child.send('cycle');
      await waitFor(() => expect(messages).toContain('opened'));
      await waitFor(async () => expect(await counts(f.ctx())).toMatchObject({ connected: 1 }));
      child.send('stop');
      await expect(exit).resolves.toEqual([0, null]);
      expect(await counts(f.ctx())).toMatchObject({ connected: 0 });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await exit.catch(() => undefined);
      await primary.stop();
      await app.redis.del(heartbeatKey(app));
    }
  }, 55_000);

  it('row 51: opens 200 with a barrier at 10, enforcing both account and worker limits', async () => {
    const template = await addMailbox(f);
    // Simulate a store larger than today's worker settings, without bypassing a live connect limit.
    await f.sql(
      `insert into mailbox_connection
        (id, account, mail_address, imap, login_name, secret_kind, login_secret, state, created_at, uid_validity, last_uid)
       select ('01928c6e-0000-7000-8000-' || lpad(i::text, 12, '0'))::uuid,
              case when i <= 8 then account else null end, i || '@example.test', imap,
              login_name, secret_kind, login_secret, 'connected', now(), uid_validity, last_uid
       from mailbox_connection cross join generate_series(1, 205) i where id = ?`,
      [template.id],
    );
    await f.sql('delete from mailbox_connection where id = ?', [template.id]);
    const release = Promise.withResolvers<void>();
    let opening = 0;
    let high = 0;
    const run = worker(f, (client) => {
      client.connect = async () => {
        opening++;
        high = Math.max(high, opening);
        try {
          await release.promise;
        } finally {
          opening--;
        }
      };
    });
    try {
      await waitFor(() => expect(opening).toBeGreaterThanOrEqual(10));
      await expect(
        vi.waitFor(() => expect(opening).toBeGreaterThan(10), { timeout: 600 }),
      ).rejects.toThrow();
      release.resolve();
      await waitFor(async () =>
        expect(await counts(f.ctx())).toEqual({ connected: 200, total: 205 }),
      );
      expect(high).toBe(10);
      expect(await counts(f.ctx(), { account: ACCOUNT })).toEqual({ connected: 5, total: 8 });
      expect(
        await f.sql(
          "select count(*)::int as count from mailbox_connection where state = 'connected' and reason = 'limit'",
        ),
      ).toEqual([{ count: 5 }]);
    } finally {
      release.resolve();
      await run.stop();
    }
    expect(run.clients.every(({ closed }) => closed)).toBe(true);
  }, 35_000);

  it('row 53: a credential change fences the old reader and uses the fresh password after reconciliation', async () => {
    const box = await addMailbox(f);
    const credentials: (string | undefined)[] = [];
    const clients: FakeImap[] = [];
    const run = worker(f, undefined, {
      createImap: factory(({ auth }) => {
        credentials.push(auth?.pass);
        const client = new FakeImap();
        clients.push(client);
        return client;
      }),
    });
    const rotated = 'changed-test-password';
    try {
      await waitFor(async () => expect(await counts(f.ctx())).toMatchObject({ connected: 1 }));
      await f.t.app.orm.em.fork().nativeUpdate(
        MailboxConnection,
        { id: box.id },
        {
          loginSecret: rotated,
        },
      );
      clients[0]?.exists(102);
      await waitFor(() => expect(clients[0]?.closed).toBe(true));
      expect(clients[0]?.reads).toEqual([]);
      await run.cycle.wake();
      await waitFor(() => expect(credentials).toEqual([PASSWORD, rotated]));
      expect(await stateOf(f, box.id)).toMatchObject({ last: 100 });
    } finally {
      await run.stop();
    }
  });

  it('row 53: local disconnect and account erase close readers before their next cycle', async () => {
    const one = await addMailbox(f);
    const two = await addMailbox(f, { address: 'two@example.test', account: OTHER_ACCOUNT });
    const run = worker(f);
    try {
      await waitFor(async () => expect(await counts(f.ctx())).toMatchObject({ connected: 2 }));
      expect(await disconnect(f.ctx(), one.id)).toEqual({ disconnected: true });
      expect(run.clients.filter(({ closed }) => closed)).toHaveLength(1);
      expect(await stateOf(f, one.id)).toBeUndefined();
      await onDeleteAccount.call(f.t.app, f.ctx(), {
        accountId: OTHER_ACCOUNT,
        userIds: [],
        subjects: {},
        anonymousId: OTHER_ACCOUNT,
      });
      expect(run.clients.every(({ closed }) => closed)).toBe(true);
      expect(await stateOf(f, two.id)).toBeUndefined();
      expect(run.cycle.asked).toEqual([30_000]);
    } finally {
      await run.stop();
    }
  });

  it.each(['peer login', 'client setup'] as const)(
    'row 54: %s errors carrying credentials reach only closed reasons',
    async (stage) => {
      const box = await addMailbox(f);
      const spy = logged();
      const retries = manualWait();
      const app = f.t.app;
      const log = spy.log;
      const sink = { ...app, log, ctx: () => f.ctx(undefined, { log }) };
      const run = startMailboxReader(sink, {
        resolver: async () => [{ address: '1.1.1.1', family: 4 }],
        retryWait: retries.wait,
        createImap: factory((opts) => {
          expect(opts.logger).toBe(false);
          expect(opts.logRaw).toBe(false);
          if (stage === 'client setup') throw new Error(LOGIN, { cause: new Error(PASSWORD) });
          const client = new FakeImap();
          client.connect = async () => {
            throw Object.assign(new Error(`${LOGIN} ${PASSWORD}`), {
              authenticationFailed: true,
              responseStatus: 'NO',
              serverResponseCode: 'AUTHENTICATIONFAILED',
            });
          };
          return client;
        }),
      });
      try {
        const refused = stage === 'peer login';
        await waitFor(async () =>
          expect(await stateOf(f, box.id)).toMatchObject({
            state: refused ? 'needs_attention' : 'connected',
            reason: refused ? 'login' : 'retrying',
          }),
        );
        await waitFor(() => expect(spy.text()).toContain('mailbox reader stopped'));
        expect(spy.text()).toContain(refused ? '"reason":"login"' : '"reason":"unavailable"');
        expect(retries.asked).toEqual(refused ? [] : [5000]);
        const snapshot = JSON.stringify({
          reasons: await f.sql('select reason from mailbox_connection'),
          logs: spy.text(),
          status: await mailboxLine(f.ctx()),
          events: await f.sql('select props from events'),
        });
        for (const secret of [LOGIN, PASSWORD]) expect(snapshot).not.toContain(secret);
      } finally {
        await run.stop();
      }
    },
  );

  it('row 55: shutdown closes every idle and opening connection and releases their leases', async () => {
    await addMailbox(f);
    await addMailbox(f, { address: 'other@example.test' });
    const run = worker(f, (client, index) => {
      if (index === 1) client.connect = () => new Promise(() => {});
    });
    try {
      await waitFor(() => {
        expect(run.clients).toHaveLength(2);
        expect(run.clients[0]?.pendingIdle).toBeDefined();
      });
      await run.stop();
      expect(run.clients.every(({ closed }) => closed)).toBe(true);
      expect(await f.sql('select holder from mailbox_reader_lease')).toEqual([]);
      expect(await counts(f.ctx())).toEqual({ connected: 0, total: 2 });
    } finally {
      await run.stop();
    }
  });
});
