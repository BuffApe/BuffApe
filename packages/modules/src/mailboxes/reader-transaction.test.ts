import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import * as db from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inboundLimits } from '../notifications/inbound-delivery.ts';
import type { InboundMail } from '../notifications/inbound-points.ts';
import { onInboundMail } from '../notifications/index.ts';
import { receiveRawMail } from '../receive-raw-mail.ts';
import { type Fixture, start } from './test/fixture.ts';
import { addMailbox, mailOn, manualWait, stateOf, waitFor, worker } from './test/reader.ts';

function observePools(shortMs = 2_000) {
  const create = db.createOrm;
  const pools: Awaited<ReturnType<typeof create>>[] = [];
  const open = vi.spyOn(db, 'createOrm').mockImplementation(async (options) => {
    const orm = await create(
      options.statementTimeoutMs === 2_000 ? { ...options, statementTimeoutMs: shortMs } : options,
    );
    pools.push(orm);
    return orm;
  });
  return { open, pools };
}

const inboundEvents = (f: Fixture) =>
  f.sql("select name, props from events where name like 'inbound_mail_%' order by at, id");
const attempts = (f: Fixture) =>
  f.sql('select state, attempts from notification_inbound order by state');

describe('mailbox hand-off', () => {
  let f: Fixture;
  const hook = vi.fn<(ctx: Ctx, mail: InboundMail) => Promise<void>>();

  beforeAll(async () => {
    f = await start({}, [onInboundMail.add(hook)]);
    await f.sql('create table test_handoff(id text)');
  });
  beforeEach(async () => {
    hook.mockReset().mockResolvedValue(undefined);
    await f.sql(
      'truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events, test_handoff',
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  afterAll(() => f.close());

  it('row 57: the hook can wait past the short idle limit and then query and commit once', async () => {
    const { open } = observePools(200);
    const { id } = await addMailbox(f);
    const waiting = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const renew = manualWait();
    hook.mockImplementation(async (ctx, mail) => {
      await ctx.em.execute('select 1');
      waiting.resolve();
      await resume.promise;
      expect(
        await ctx.em.execute("select current_setting('statement_timeout') as deadline"),
      ).toEqual([{ deadline: '31s' }]);
      await ctx.em.execute('insert into test_handoff values (?)', [mail.messageId]);
    });
    const run = worker(f, (client) => mailOn(client), { renewWait: renew.wait });
    const lease = () => f.sql('select holder, expires_at from mailbox_reader_lease');
    try {
      await waiting.promise;
      const initial = await lease();
      await renew.wake();
      await waitFor(async () => expect(await lease()).not.toEqual(initial));
      expect(await stateOf(f, id)).toMatchObject({ last: 100 });
      expect(run.clients[0]?.reads).toHaveLength(2);
      await delay(1_400); // The injected short pool kills idle transactions after 1.2 s.
      resume.resolve();
      await waitFor(async () => expect(await stateOf(f, id)).toMatchObject({ last: 101 }));
      expect(hook).toHaveBeenCalledTimes(1);
      expect(await f.sql('select id from test_handoff')).toEqual([{ id: '<101@example.test>' }]);
      expect(await inboundEvents(f)).toEqual([
        { name: 'inbound_mail_received', props: { service: 'mailbox', size: 'small' } },
      ]);
      expect(open.mock.calls.map(([options]) => options.statementTimeoutMs)).toEqual([
        2000, 31_000,
      ]);
    } finally {
      resume.resolve();
      await run.stop();
    }
  });

  it('row 58: five event writes failing after the hook returns give up and let later mail through', async () => {
    const { id } = await addMailbox(f);
    hook.mockImplementation(async (ctx, mail) => {
      await ctx.em.execute('insert into test_handoff values (?)', [mail.messageId]);
      if (mail.messageId === '<101@example.test>') await delay(30);
    });
    await f.sql(`create function refuse_received() returns trigger language plpgsql as $$
      begin
        if new.name = 'inbound_mail_received' and exists
          (select 1 from test_handoff where id = '<101@example.test>') then
          raise exception 'fixture';
        end if;
        return new;
      end $$`);
    await f.sql(
      'create trigger refuse_received before insert on events for each row execute function refuse_received()',
    );
    const run = worker(f, (client) => mailOn(client, 102));
    try {
      for (let n = 1; n < 5; n++) {
        await waitFor(() => expect(run.retries.asked).toHaveLength(n));
        expect(await attempts(f)).toEqual([{ state: 'failed', attempts: n }]);
        expect(await stateOf(f, id)).toMatchObject({ last: 100 });
        expect(await f.sql('select id from test_handoff')).toEqual([]);
        expect(await inboundEvents(f)).toEqual([]);
        await run.retries.wake();
      }
      await waitFor(async () => expect(await stateOf(f, id)).toMatchObject({ last: 102 }));
      expect(run.retries.asked).toEqual([5000, 30_000, 120_000, 600_000]);
      expect(hook.mock.calls.map(([, mail]) => mail.messageId)).toEqual([
        ...Array(5).fill('<101@example.test>'),
        '<102@example.test>',
      ]);
      expect(await attempts(f)).toEqual([
        { state: 'done', attempts: 0 },
        { state: 'failed', attempts: 5 },
      ]);
      expect(await f.sql('select id from test_handoff')).toEqual([{ id: '<102@example.test>' }]);
      expect(await inboundEvents(f)).toEqual([
        { name: 'inbound_mail_refused', props: { service: 'mailbox', kind: 'gave_up' } },
        { name: 'inbound_mail_received', props: { service: 'mailbox', size: 'small' } },
      ]);
    } finally {
      await run.stop();
      await f.sql('drop trigger refuse_received on events');
      await f.sql('drop function refuse_received()');
    }
  });

  it.each(['local cutoff', 'different holder', 'database expiry'] as const)(
    'row 59: %s during the hook rolls back without counting an attempt',
    async (loss) => {
      const { id } = await addMailbox(f);
      const waiting = Promise.withResolvers<number>();
      const resume = Promise.withResolvers<void>();
      hook.mockImplementation(async (ctx, mail) => {
        await ctx.em.execute('insert into test_handoff values (?)', [mail.messageId]);
        const [backend] = await ctx.em.execute<{ pid: number }[]>('select pg_backend_pid() as pid');
        waiting.resolve(backend?.pid ?? -1);
        await resume.promise;
      });
      const run = worker(f, (client) => mailOn(client), {
        leaseTiming: {
          lifetime: 30_000,
          renew: 10_000,
          local: loss === 'local cutoff' ? 800 : 25_000,
        },
        renewWait: manualWait().wait,
      });
      let replacement: ReturnType<typeof worker> | undefined;
      try {
        const pid = await waiting.promise;
        expect(pid).toBeGreaterThan(0);
        if (loss === 'local cutoff') {
          await waitFor(() => expect(run.clients[0]?.closed).toBe(true));
          expect(await stateOf(f, id)).toMatchObject({ holder: expect.any(String) });
        } else if (loss === 'different holder') {
          await f.sql('update mailbox_reader_lease set holder = ? where mailbox = ?', [
            randomUUID(),
            id,
          ]);
          expect(run.clients[0]?.closed).toBe(false);
        } else {
          await f.sql("update mailbox_reader_lease set expires_at = now() - interval '1 second'");
          expect(run.clients[0]?.closed).toBe(false);
        }
        resume.resolve();
        await waitFor(async () =>
          expect(
            await f.sql(
              'select pid from pg_stat_activity where pid = ? and xact_start is not null',
              [pid],
            ),
          ).toEqual([]),
        );
        expect(await stateOf(f, id)).toMatchObject({ last: 100 });
        expect(await attempts(f)).toEqual([]);
        expect(await inboundEvents(f)).toEqual([]);
        expect(await f.sql('select id from test_handoff')).toEqual([]);

        await run.stop();
        await f.sql("update mailbox_reader_lease set expires_at = now() - interval '1 second'");
        replacement = worker(f, (client) => mailOn(client));
        await waitFor(async () => expect(await stateOf(f, id)).toMatchObject({ last: 101 }));
        expect(hook).toHaveBeenCalledTimes(2);
        expect(await attempts(f)).toEqual([{ state: 'done', attempts: 0 }]);
        expect(await f.sql('select id from test_handoff')).toEqual([{ id: '<101@example.test>' }]);
        expect(await inboundEvents(f)).toHaveLength(1);
      } finally {
        resume.resolve();
        await Promise.all([run.stop(), replacement?.stop()]);
      }
    },
  );

  it.each(['lease renewal', 'cursor read'] as const)(
    'row 60: a blocked %s times out on the short pool',
    async (operation) => {
      observePools(700);
      const { id } = await addMailbox(f);
      const renew = manualWait();
      const run = worker(f, undefined, { renewWait: renew.wait });
      const renewal = operation === 'lease renewal';
      const pending = () =>
        f.sql(
          `select pid from pg_stat_activity where datname = current_database()
            and pid <> pg_backend_pid() and state = 'active' and wait_event_type = 'Lock'
            and query like ?`,
          [
            renewal
              ? 'update mailbox_reader_lease set expires_at%'
              : 'select id from mailbox_connection%for share',
          ],
        );
      try {
        await waitFor(() => expect(run.clients[0]?.pendingIdle).toBeDefined());
        if (!renewal) {
          run.clients[0]?.close();
          await waitFor(() => expect(run.retries.asked).toHaveLength(1));
        }
        await f.t.app.orm.em.fork().transactional(async (em) => {
          await em.execute(
            renewal
              ? 'select holder from mailbox_reader_lease where mailbox = ? for update'
              : 'select id from mailbox_connection where id = ? for update',
            [id],
          );
          await (renewal ? renew : run.retries).wake();
          await waitFor(async () => expect(await pending()).toHaveLength(1));
          await vi.waitFor(async () => expect(await pending()).toEqual([]), { timeout: 1_600 });
        });
        if (renewal) expect(run.clients[0]?.closed).toBe(true);
        else await waitFor(() => expect(run.retries.asked).toHaveLength(2));
      } finally {
        await run.stop();
      }
    },
  );

  it('row 61: the hand-off pool starts on first mail and shutdown leaves no clients or timers', async () => {
    const { id } = await addMailbox(f);
    const { open, pools } = observePools();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const run = worker(f);
    try {
      await waitFor(() => expect(run.clients[0]?.pendingIdle).toBeDefined());
      expect(open).toHaveBeenCalledTimes(1);
      const client = run.clients[0];
      if (!client) throw new Error('missing fixture client');
      const idle = client.pendingIdle;
      mailOn(client);
      client.exists(102);
      await waitFor(() => {
        expect(client.pendingIdle).toBeDefined();
        expect(client.pendingIdle).not.toBe(idle);
      });
      expect(open).toHaveBeenCalledTimes(2);
      expect(open.mock.calls[1]?.[0]).toMatchObject({ poolMax: 2 });
      const readerPools = await Promise.all(
        pools.map((orm) => orm.em.getConnection().getNativeClient()),
      );
      expect(readerPools.map(({ totalCount }) => totalCount)).toEqual([1, 1]);
      await run.stop();
      expect(client.closed).toBe(true);
      expect(
        readerPools.map(({ totalCount, waitingCount, ended }) => [totalCount, waitingCount, ended]),
      ).toEqual([
        [0, 0, true],
        [0, 0, true],
      ]);
      expect(vi.getTimerCount()).toBe(0);
      vi.useRealTimers();
      expect(await stateOf(f, id)).toMatchObject({ last: 101 });
    } finally {
      await run.stop();
    }
  });

  it('row 69: waiting for the mailbox pool leaves slots for provider mail', async () => {
    const { pools } = observePools();
    const boxes = await Promise.all(
      [0, 1, 2, 3].map((i) => addMailbox(f, { address: `mailbox-${i}@example.test` })),
    );
    const release = Promise.withResolvers<void>();
    hook.mockImplementation(async (_ctx, mail) => {
      if (mail.service === 'mailbox') await release.promise;
    });
    const run = worker(f, (client) => mailOn(client));
    try {
      await waitFor(async () => {
        const pool = await pools[1]?.em.getConnection().getNativeClient();
        expect(pool?.waitingCount).toBe(2);
        expect(hook.mock.calls.map(([, mail]) => mail.service)).toEqual(['mailbox', 'mailbox']);
      });
      const provider = await receiveRawMail(f.t, 'Message-ID: <provider@example.test>\r\n\r\n');
      expect(provider.statusCode).toBe(204);
      expect(hook.mock.calls.map(([, mail]) => mail.service)).toEqual([
        'mailbox',
        'mailbox',
        'post',
      ]);
      release.resolve();
      await waitFor(async () => {
        const positions = await Promise.all(boxes.map(({ id }) => stateOf(f, id)));
        expect(positions.map((position) => position?.last)).toEqual([101, 101, 101, 101]);
      });
      expect(hook).toHaveBeenCalledTimes(5);
    } finally {
      release.resolve();
      await run.stop();
    }
  });
});

describe('stalled claims', () => {
  let f: Fixture;
  const first = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let calls = 0;
  beforeAll(async () => {
    f = await start({}, [
      onInboundMail.add(async () => {
        if (++calls === 1) {
          first.resolve();
          await release.promise;
        }
      }),
    ]);
  });
  afterAll(() => f.close());

  it('row 50: a stalled claim transaction cannot strand a replacement reader', async () => {
    const budget = inboundLimits.hookBudgetMs;
    inboundLimits.hookBudgetMs = 500;
    const { id } = await addMailbox(f);
    const body = Buffer.from('Message-ID: <stalled-claim@example.test>\r\n\r\nText\r\n');
    const make = (client: ReturnType<typeof worker>['clients'][number]) => {
      client.uidNext = 102;
      client.reply = async function* (_range, query) {
        yield query.size ? { uid: 101, size: body.length } : { uid: 101, source: body };
      };
    };
    const old = worker(f, make, {
      leaseTiming: { lifetime: 2600, renew: 450, local: 1200 },
      renewWait: manualWait().wait,
    });
    let replacement: ReturnType<typeof worker> | undefined;
    try {
      await first.promise;
      await waitFor(async () =>
        expect(
          await f.sql(
            'select expires_at <= clock_timestamp() as expired from mailbox_reader_lease where mailbox = ?',
            [id],
          ),
        ).toEqual([{ expired: true }]),
      );
      replacement = worker(f, make);
      await waitFor(async () => expect(await stateOf(f, id)).toMatchObject({ last: 101 }));
      expect(calls).toBe(2);
      expect(await f.sql('select key from notification_inbound')).toHaveLength(1);
    } finally {
      release.resolve();
      await Promise.all([old.stop(), replacement?.stop()]);
      inboundLimits.hookBudgetMs = budget;
    }
  }, 15_000);
});
