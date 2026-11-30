import type { Ctx } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inboundLimits } from '../notifications/inbound-delivery.ts';
import { type InboundMail, onInboundMail } from '../notifications/index.ts';
import { receiveRawMail } from '../receive-raw-mail.ts';
import { disconnect } from './connect.ts';
import { type Fixture, member, start } from './test/fixture.ts';
import { addMailbox, mailOn, stateOf, waitFor, worker } from './test/reader.ts';

describe('cancelling an inbound mail hook', () => {
  let f: Fixture;
  const hook = vi.fn<(ctx: Ctx, mail: InboundMail) => Promise<void>>();
  const attempts = () => f.sql('select state, attempts from notification_inbound');
  const writes = () => f.sql('select value from test_nested order by value');
  const inboundEvents = () => f.sql("select name from events where name like 'inbound_mail_%'");
  const pidOf = async (em: Ctx['em']) =>
    (await em.execute<{ pid: number }[]>('select pg_backend_pid() as pid'))[0]?.pid ?? -1;

  function pausedSavepoint() {
    const started = Promise.withResolvers<number>();
    const resume = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<boolean>();
    hook.mockImplementationOnce(async (ctx) => {
      let lateWrite = false;
      try {
        await ctx.em.transactional(async (em) => {
          await em.execute("insert into test_nested values ('before stop')");
          started.resolve(await pidOf(em));
          await resume.promise;
          await em.execute("insert into test_nested values ('after stop')");
          lateWrite = true;
        });
      } finally {
        finished.resolve(lateWrite);
      }
    });
    return { started: started.promise, resume: resume.resolve, finished: finished.promise };
  }

  const waitForRollback = (pid: number) =>
    waitFor(async () =>
      expect(
        await f.sql('select pid from pg_stat_activity where pid = ? and xact_start is not null', [
          pid,
        ]),
      ).toEqual([]),
    );

  beforeAll(async () => {
    f = await start({}, [onInboundMail.add(hook)]);
    await f.sql('create table test_nested(value text)');
  });
  beforeEach(async () => {
    hook.mockReset().mockResolvedValue(undefined);
    await f.sql(
      'truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events, test_nested',
    );
  });
  afterAll(() => f.close());

  it('row 65 E: a stopped mailbox savepoint cannot write after rollback', async () => {
    const { id } = await addMailbox(f);
    const first = pausedSavepoint();
    const run = worker(f, (client) => mailOn(client));
    try {
      const pid = await first.started;
      expect(pid).toBeGreaterThan(0);
      expect(await disconnect(f.ctx(member), id)).toEqual({ disconnected: true });
      await waitForRollback(pid);
      first.resume();
      expect({ wrote: await first.finished, rows: await writes() }).toEqual({
        wrote: false,
        rows: [],
      });
      expect(await attempts()).toEqual([]);
      expect(await inboundEvents()).toEqual([]);
    } finally {
      first.resume();
      await run.stop();
    }
  });

  it('row 65 F: a stopped savepoint cannot write into another mailbox hand-off', async () => {
    const { id } = await addMailbox(f);
    const first = pausedSavepoint();
    const nextStarted = Promise.withResolvers<number>();
    const nextResume = Promise.withResolvers<void>();
    hook.mockImplementationOnce(async (ctx) => {
      nextStarted.resolve(await pidOf(ctx.em));
      await nextResume.promise;
      await ctx.em.execute("insert into test_nested values ('next mailbox')");
    });
    const run = worker(f, (client) => mailOn(client));
    try {
      const firstPid = await first.started;
      expect(await disconnect(f.ctx(member), id)).toEqual({ disconnected: true });
      await waitForRollback(firstPid);

      const next = await addMailbox(f, { address: 'next@example.test' });
      await run.cycle.wake();
      const nextPid = await nextStarted.promise;
      first.resume();
      const wrote = await first.finished;
      nextResume.resolve();
      await waitFor(async () =>
        expect((await stateOf(f, next.id))?.last === 101 || run.retries.asked.length > 0).toBe(
          true,
        ),
      );
      expect({
        reused: nextPid === firstPid,
        wrote,
        attempts: await attempts(),
        rows: await writes(),
      }).toEqual({
        reused: false,
        wrote: false,
        attempts: [{ state: 'done', attempts: 0 }],
        rows: [{ value: 'next mailbox' }],
      });
      expect(hook).toHaveBeenCalledTimes(2);
      expect(await inboundEvents()).toEqual([{ name: 'inbound_mail_received' }]);
    } finally {
      first.resume();
      nextResume.resolve();
      await run.stop();
    }
  });

  it('row 65 D: a hook can disconnect its own mailbox and record the disconnect', async () => {
    const { id } = await addMailbox(f);
    const answer = Promise.withResolvers<{ disconnected: boolean }>();
    hook.mockImplementationOnce(async (ctx) => {
      const result = disconnect({ ...ctx, actor: member }, id);
      answer.resolve(result);
      await result;
    });
    const run = worker(f, (client) => mailOn(client));
    try {
      await expect(answer.promise).resolves.toEqual({ disconnected: true });
      expect(run.clients[0]?.closed).toBe(true);
      expect(await stateOf(f, id)).toBeUndefined();
      expect(await f.sql("select name from events where name = 'mailbox_disconnected'")).toEqual([
        { name: 'mailbox_disconnected' },
      ]);
      expect(await inboundEvents()).toEqual([]);
      expect(await attempts()).toEqual([]);
    } finally {
      await run.stop();
    }
  });

  it('row 65 D: other disconnects still follow the caller transaction', async () => {
    const { id } = await addMailbox(f);
    const ctx = f.ctx(member);
    const rollback = new Error('fixture rollback');
    await expect(
      ctx.em.transactional(async (em) => {
        expect(await disconnect({ ...ctx, em }, id)).toEqual({ disconnected: true });
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    expect(await stateOf(f, id)).toMatchObject({ last: 100 });
    expect(await f.sql("select name from events where name = 'mailbox_disconnected'")).toEqual([]);
  });

  it('row 15: a timed-out provider savepoint cannot write after the 503', async () => {
    const original = inboundLimits.hookBudgetMs;
    inboundLimits.hookBudgetMs = 800;
    const first = pausedSavepoint();
    const raw = 'Message-ID: <provider-savepoint@example.test>\r\n\r\n';
    const sent = receiveRawMail(f.t, raw);
    try {
      expect(await first.started).toBeGreaterThan(0);
      expect((await sent).statusCode).toBe(503);
      expect(await attempts()).toEqual([{ state: 'failed', attempts: 1 }]);
      first.resume();
      expect({ wrote: await first.finished, rows: await writes() }).toEqual({
        wrote: false,
        rows: [],
      });
      expect((await receiveRawMail(f.t, raw)).statusCode).toBe(204);
      expect(await attempts()).toEqual([{ state: 'done', attempts: 1 }]);
      expect(await inboundEvents()).toEqual([{ name: 'inbound_mail_received' }]);
    } finally {
      first.resume();
      await sent.catch(() => undefined);
      inboundLimits.hookBudgetMs = original;
    }
  });
});
