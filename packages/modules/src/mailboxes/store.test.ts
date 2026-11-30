import type { EntityManager } from '@buffcore/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect } from './connect.ts';
import { MailboxRefused } from './refusal.ts';
import {
  ACCOUNT,
  connectInput,
  type Fixture,
  fakeMail,
  OTHER_ACCOUNT,
  pausedMail,
  start,
} from './test/fixture.ts';

const reasonOf = (pending: Promise<unknown>) =>
  pending.then(
    () => 'passed',
    (error: unknown) => (error instanceof MailboxRefused ? error.reason : error),
  );
const lockAccount = (em: EntityManager) =>
  em.execute('select id from accounts where id = ? for update', [ACCOUNT]);
const lockLimit = (em: EntityManager) =>
  em.execute('select pg_advisory_xact_lock(hashtext(?))', ['mailboxes:limit']);

async function within(pending: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve('still waiting'), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe('mailbox insert transactions', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await start({ total: 1 });
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
  });

  async function holding(
    lock: (em: EntityManager) => Promise<unknown>,
    run: (pid: number) => Promise<void>,
  ) {
    await f.ctx().em.transactional(async (em) => {
      await lock(em);
      const [backend] = await em.execute<{ pid: number }[]>('select pg_backend_pid() as pid');
      if (!backend) expect.unreachable();
      await run(backend.pid);
    });
  }

  async function waitForBlockedBy(pid: number) {
    await vi.waitFor(
      async () => {
        const [row] = await f.sql<{ blocked: boolean }>(
          'select exists(select 1 from pg_stat_activity where ? = any(pg_blocking_pids(pid))) as blocked',
          [pid],
        );
        expect(row?.blocked).toBe(true);
      },
      { timeout: 1500 },
    );
  }

  it('row 11: an account lock cannot block another account from connecting', async () => {
    const smtp = fakeMail();
    const pending: Promise<unknown>[] = [];
    try {
      await holding(lockAccount, async (pid) => {
        pending.push(reasonOf(connect(smtp.deps, f.ctx(), connectInput())));
        await waitForBlockedBy(pid);
        const other = reasonOf(
          connect(
            smtp.deps,
            f.ctx(),
            connectInput({
              account: OTHER_ACCOUNT,
              address: 'other@mail.example.com',
            }),
          ),
        );
        pending.push(other);
        expect(await within(other, 1500)).toBe('passed');
      });
      expect(await Promise.all(pending)).toEqual(['limit', 'passed']);
    } finally {
      await Promise.all(pending);
    }
  });

  it('row 11: connect holds the account share lock while waiting for the limit lock', async () => {
    let pending: Promise<unknown> | undefined;
    try {
      await holding(lockLimit, async (pid) => {
        pending = reasonOf(connect(fakeMail().deps, f.ctx(), connectInput()));
        await waitForBlockedBy(pid);
        await expect(
          f.sql('select id from accounts where id = ? for update nowait', [ACCOUNT]),
        ).rejects.toMatchObject({ code: '55P03' });
      });
      expect(await pending).toBe('passed');
    } finally {
      await pending;
    }
  });

  it.each([
    { name: 'account', lock: lockAccount },
    { name: 'limit', lock: lockLimit },
  ])('row 11: a held $name lock times out with unavailable', async ({ lock }) => {
    let pending: Promise<unknown> | undefined;
    try {
      await holding(lock, async (pid) => {
        pending = reasonOf(connect(fakeMail().deps, f.ctx(), connectInput()));
        await waitForBlockedBy(pid);
        expect(await within(pending, 5000)).toBe('unavailable');
      });
      expect(await f.sql('select id from mailbox_connection')).toEqual([]);
    } finally {
      await pending;
    }
  });

  it('row 16: two repeatable-read callers cannot both connect under a cap of one', async () => {
    const smtp = pausedMail(2);
    const attempts = [ACCOUNT, OTHER_ACCOUNT].map((account, index) => {
      const ctx = f.ctx();
      return reasonOf(
        ctx.em.transactional(async (em) => {
          await em.execute('set transaction isolation level repeatable read');
          // Start both snapshots before either caller can reach the insert.
          await em.execute('select id from mailbox_connection');
          return connect(
            smtp.deps,
            { ...ctx, em },
            connectInput({
              account,
              address: `box${index}@mail.example.com`,
            }),
          );
        }),
      );
    });
    try {
      await Promise.race([
        smtp.ready,
        ...attempts.map((answer) => answer.then(() => expect.unreachable())),
      ]);
    } finally {
      smtp.resume();
      await Promise.all(attempts);
    }
    expect((await Promise.all(attempts)).sort()).toEqual(['limit', 'passed']);
    expect(await f.sql('select id from mailbox_connection')).toHaveLength(1);
  });
});
