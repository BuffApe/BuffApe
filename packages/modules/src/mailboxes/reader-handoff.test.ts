import { setTimeout as delay } from 'node:timers/promises';
import type { Ctx } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type InboundMail, onInboundMail } from '../notifications/index.ts';
import { disconnect } from './connect.ts';
import { send } from './send.ts';
import {
  connectInput,
  type Fixture,
  fakeMail,
  mail,
  member,
  OTHER_ACCOUNT,
  start,
} from './test/fixture.ts';
import { addMailbox, mailOn, manualWait, stateOf, waitFor, worker } from './test/reader.ts';

describe('mailbox changes during a hand-off', () => {
  let f: Fixture;
  const hook = vi.fn<(ctx: Ctx, mail: InboundMail) => Promise<void>>();
  const inboundEvents = () =>
    f.sql("select name, props from events where name like 'inbound_mail_%'");
  const attempts = () => f.sql('select state, attempts from notification_inbound');
  const hookWrites = () => f.sql('select id from test_handoff');
  const advances = () => f.sql('select mailbox, uid::float8 as uid from test_advances');

  function pausedHook(after?: (ctx: Ctx) => Promise<void>) {
    const started = Promise.withResolvers<number>();
    const resume = Promise.withResolvers<void>();
    hook.mockImplementationOnce(async (ctx, mail) => {
      await ctx.em.execute('insert into test_handoff values (?)', [mail.messageId]);
      const [backend] = await ctx.em.execute<{ pid: number }[]>('select pg_backend_pid() as pid');
      started.resolve(backend?.pid ?? -1);
      await resume.promise;
      await after?.(ctx);
    });
    const run = worker(f, (client) => mailOn(client), { renewWait: manualWait().wait });
    return { run, started: started.promise, release: resume.resolve };
  }

  async function expectRolledBack() {
    expect(await advances()).toEqual([]);
    expect(await hookWrites()).toEqual([]);
    expect(await attempts()).toEqual([]);
    expect(await inboundEvents()).toEqual([]);
  }

  beforeAll(async () => {
    f = await start({}, [onInboundMail.add(hook)]);
    await f.sql('create table test_handoff(id text)');
    await f.sql('create table test_advances(mailbox uuid, uid bigint)');
    await f.sql(`create function record_advance() returns trigger language plpgsql as $$
      begin
        if new.last_uid > old.last_uid then
          insert into test_advances values (new.id, new.last_uid);
        end if;
        return new;
      end $$`);
    await f.sql(
      'create trigger record_advance after update of last_uid on mailbox_connection for each row execute function record_advance()',
    );
  });
  beforeEach(async () => {
    hook.mockReset().mockResolvedValue(undefined);
    await f.sql(
      'truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events, test_handoff, test_advances',
    );
  });
  afterAll(() => f.close());

  it('row 64: a hook sends from its own mailbox and hands the mail off once', async () => {
    const box = await addMailbox(f, { smtp: connectInput().smtp });
    const lib = fakeMail();
    const reply = Promise.withResolvers<string>();
    hook.mockImplementation(async (ctx) => {
      const sending = send(lib.deps, { ...ctx, actor: member }, box.id, mail);
      reply.resolve(sending);
      await sending;
    });
    const run = worker(f, (client) => mailOn(client));
    try {
      await expect(reply.promise).resolves.toMatch(/@mail\.example\.com>$/);
      await waitFor(async () => expect(await stateOf(f, box.id)).toMatchObject({ last: 101 }));
      expect(lib.seen.sent).toEqual([expect.objectContaining({ from: box.address, to: mail.to })]);
      expect(hook).toHaveBeenCalledTimes(1);
      expect(await advances()).toEqual([{ mailbox: box.id, uid: 101 }]);
      expect(await attempts()).toEqual([{ state: 'done', attempts: 0 }]);
      expect(await inboundEvents()).toEqual([
        { name: 'inbound_mail_received', props: { service: 'mailbox', size: 'small' } },
      ]);
    } finally {
      await run.stop();
    }
  });

  it('row 65: local disconnect abandons a running hook and removes the secret immediately', async () => {
    const { id } = await addMailbox(f);
    const lateWrite = Promise.withResolvers<boolean>();
    const { run, started, release } = pausedHook(async (ctx) => {
      lateWrite.resolve(
        await ctx.em.execute("insert into test_handoff values ('late')").then(
          () => true,
          () => false,
        ),
      );
    });
    try {
      const pid = await started;
      expect(pid).toBeGreaterThan(0);
      expect(await stateOf(f, id)).toMatchObject({ last: 100 });
      const began = performance.now();
      expect(await disconnect(f.ctx(member), id)).toEqual({ disconnected: true });
      expect(performance.now() - began).toBeLessThan(2_000);
      expect(run.clients[0]?.closed).toBe(true);
      expect(await f.sql('select id from mailbox_connection where id = ?', [id])).toEqual([]);
      await waitFor(async () =>
        expect(
          await f.sql('select pid from pg_stat_activity where pid = ? and xact_start is not null', [
            pid,
          ]),
        ).toEqual([]),
      );
      await expectRolledBack();
      release();
      expect(await lateWrite.promise).toBe(false);
      await expectRolledBack();
      expect(run.retries.asked).toEqual([]);
    } finally {
      release();
      await run.stop();
    }
  });

  it('row 66: removing the account during a hook prevents all hand-off writes', async () => {
    const { id } = await addMailbox(f, { account: OTHER_ACCOUNT });
    const { run, started, release } = pausedHook();
    try {
      await started;
      // Remove the account without the local privacy stop to exercise the final database fence.
      await f.t.app.orm.em.fork().transactional(async (em) => {
        await em.execute("set local lock_timeout = '1s'");
        await em.execute('delete from accounts where id = ?', [OTHER_ACCOUNT]);
      });
      expect(run.clients[0]?.closed).toBe(false);
      release();
      await waitFor(async () => {
        expect(run.clients[0]?.closed).toBe(true);
        expect(
          await f.sql('select holder from mailbox_reader_lease where mailbox = ?', [id]),
        ).toEqual([]);
      });
      expect(await stateOf(f, id)).toMatchObject({ last: 100 });
      await expectRolledBack();
      expect(run.retries.asked).toEqual([]);
    } finally {
      release();
      await run.stop();
    }
  });

  it('row 67: the account write runs during the hook and advance waits past three seconds', async () => {
    const { id, account } = await addMailbox(f);
    const { run, started, release } = pausedHook();
    const locked = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    const pending = (pid: number) =>
      f.sql(
        `select pid from pg_stat_activity where pid = ? and wait_event_type = 'Lock'
        and query like 'select id from accounts%for share'`,
        [pid],
      );
    let write: Promise<void> | undefined;
    try {
      const pid = await started;
      write = f.t.app.orm.em.fork().transactional(async (em) => {
        await em.execute("set local lock_timeout = '1s'");
        await em.execute("update accounts set time_zone = 'UTC' where id = ?", [account]);
        locked.resolve();
        await commit.promise;
      });
      await Promise.race([locked.promise, write]);
      release();
      await waitFor(async () => expect(await pending(pid)).toHaveLength(1));
      await delay(3_100);
      expect(await pending(pid)).toHaveLength(1);
      expect(await stateOf(f, id)).toMatchObject({ last: 100 });
      await expectRolledBack();
      commit.resolve();
      await write;
      await waitFor(async () => expect(await stateOf(f, id)).toMatchObject({ last: 101 }));
      expect(hook).toHaveBeenCalledTimes(1);
      expect(await advances()).toEqual([{ mailbox: id, uid: 101 }]);
      expect(await hookWrites()).toEqual([{ id: '<101@example.test>' }]);
      expect(await inboundEvents()).toHaveLength(1);
      expect(await attempts()).toEqual([{ state: 'done', attempts: 0 }]);
    } finally {
      commit.resolve();
      release();
      await Promise.allSettled([write, run.stop()]);
    }
  });

  it('row 68: only the new holder advances after a disconnect and reconnect', async () => {
    const old = await addMailbox(f);
    const { run, started, release } = pausedHook();
    let next: ReturnType<typeof worker> | undefined;
    try {
      await started;
      const before = await stateOf(f, old.id);
      expect(before).toMatchObject({ holder: expect.any(String), last: 100 });
      // A disconnect on another process deletes the row without calling the local stop.
      const removed = await f.t.app.orm.em.fork().transactional(async (em) => {
        await em.execute("set local lock_timeout = '1s'");
        return em.execute(
          'delete from mailbox_connection where id = ? returning last_uid::float8 as last',
          [old.id],
        );
      });
      expect(removed).toEqual([{ last: 100 }]);
      const fresh = await addMailbox(f, { address: old.address });
      next = worker(f, (client) => mailOn(client));
      await waitFor(async () =>
        expect(await stateOf(f, fresh.id)).toMatchObject({ holder: expect.any(String), last: 101 }),
      );
      expect((await stateOf(f, fresh.id))?.holder).not.toBe(before?.holder);
      expect(run.clients[0]?.closed).toBe(false);
      release();
      await waitFor(() => expect(run.clients[0]?.closed).toBe(true));
      expect(run.retries.asked).toEqual([]);
      expect(hook).toHaveBeenCalledTimes(2);
      expect(await advances()).toEqual([{ mailbox: fresh.id, uid: 101 }]);
      expect(await hookWrites()).toEqual([]);
      expect(await attempts()).toEqual([{ state: 'done', attempts: 0 }]);
      expect(await inboundEvents()).toHaveLength(1);
    } finally {
      release();
      await Promise.all([run.stop(), next?.stop()]);
    }
  });
});
