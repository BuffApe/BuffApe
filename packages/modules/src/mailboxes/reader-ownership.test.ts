import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onInboundMail } from '../notifications/inbound-points.ts';
import { counts } from './list.ts';
import { mailboxLine } from './status.ts';
import { type Fixture, start } from './test/fixture.ts';
import { addMailbox, manualWait, stateOf, waitFor, worker } from './test/reader.ts';

const timing = { lifetime: 2600, renew: 450, local: 1200 };
const body = Buffer.from('Message-ID: <takeover@example.test>\r\n\r\nData\r\n');

describe('reader ownership', () => {
  let f: Fixture;
  const hook = vi.fn(async () => {});
  beforeAll(async () => {
    f = await start({}, [onInboundMail.add(hook)]);
  });
  beforeEach(async () => {
    hook.mockClear();
    await f.sql('truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events');
  });
  afterAll(() => f.close());

  it.each(['open', 'IDLE', 'FETCH'] as const)(
    'row 50: silent loss in %s cannot overlap with a replacement dial',
    async (stage) => {
      const { id } = await addMailbox(f);
      const renew = manualWait();
      const started = Promise.withResolvers<void>();
      const old = worker(
        f,
        (client) => {
          const stall = () => new Promise<void>((resolve) => client.once('close', resolve));
          if (stage === 'open')
            client.connect = async () => {
              started.resolve();
              await stall();
            };
          if (stage === 'IDLE') {
            const idle = client.idle;
            client.idle = () => {
              started.resolve();
              return idle();
            };
          }
          if (stage === 'FETCH') {
            client.uidNext = 102;
            client.reply = async function* (_range, query) {
              if (query.size) yield { uid: 101, size: body.length };
              else {
                started.resolve();
                await stall();
              }
            };
          }
        },
        { leaseTiming: timing, renewWait: renew.wait },
      );
      let spare: ReturnType<typeof worker> | undefined;
      try {
        await started.promise;
        const closedBeforeDial: boolean[] = [];
        spare = worker(f, () => closedBeforeDial.push(old.clients[0]?.closed === true), {
          leaseTiming: timing,
        });
        await waitFor(() => expect(spare?.cycle.asked).toHaveLength(1));
        await waitFor(() => expect(old.clients[0]?.closed).toBe(true));
        expect(closedBeforeDial).toEqual([]);
        await waitFor(async () =>
          expect(
            await f.sql(
              'select expires_at <= clock_timestamp() as expired from mailbox_reader_lease where mailbox = ?',
              [id],
            ),
          ).toEqual([{ expired: true }]),
        );
        await spare.cycle.wake();
        await waitFor(() => expect(closedBeforeDial).toEqual([true]));
        expect(await f.sql('select key from notification_inbound')).toEqual([]);
      } finally {
        await Promise.all([old.stop(), spare?.stop()]);
      }
    },
  );

  it('row 50: a zero-row renewal closes IDLE immediately after the holder changes', async () => {
    const { id } = await addMailbox(f);
    const renew = manualWait();
    const run = worker(f, undefined, { renewWait: renew.wait });
    try {
      await waitFor(() => expect(run.clients[0]?.pendingIdle).toBeDefined());
      const holder = randomUUID();
      await f.sql('update mailbox_reader_lease set holder = ? where mailbox = ?', [holder, id]);
      await renew.wake();
      await waitFor(() => expect(run.clients[0]?.closed).toBe(true));
      await run.stop();
      expect(
        await f.sql('select holder from mailbox_reader_lease where mailbox = ?', [id]),
      ).toEqual([{ holder }]);
    } finally {
      await run.stop();
    }
  });

  it('row 50: confirmed renewals keep the same healthy reader past its first expiry', async () => {
    const { id } = await addMailbox(f);
    const run = worker(f, undefined, { leaseTiming: timing });
    const lease = async () =>
      (
        await f.sql<{ holder: string; expires: string }>(
          'select holder, expires_at::text as expires from mailbox_reader_lease where mailbox = ?',
          [id],
        )
      )[0];
    try {
      await waitFor(() => expect(run.clients[0]?.pendingIdle).toBeDefined());
      const first = await lease();
      expect(first?.holder).toBeDefined();
      await waitFor(async () => {
        expect(await lease()).toMatchObject({ holder: first?.holder });
        expect(
          await f.sql<{ past: boolean }[]>('select ?::timestamptz < clock_timestamp() as past', [
            first?.expires,
          ]),
        ).toEqual([{ past: true }]);
      });
      expect(run.clients).toHaveLength(1);
      expect(run.clients[0]?.closed).toBe(false);
      expect((await counts(f.ctx())).connected).toBe(1);
    } finally {
      await run.stop();
    }
  });

  it('rows 50 and 56: a stalled renewal expires, removes live status and permits takeover', async () => {
    const { id } = await addMailbox(f);
    const renew = manualWait();
    const old = worker(f, undefined, { leaseTiming: timing, renewWait: renew.wait });
    let spare: ReturnType<typeof worker> | undefined;
    try {
      await waitFor(async () => expect((await counts(f.ctx())).connected).toBe(1));
      await waitFor(async () => expect((await counts(f.ctx())).connected).toBe(0));
      expect(old.clients[0]?.closed).toBe(true);
      expect(
        await f.sql(
          'select opened, expires_at <= clock_timestamp() as expired from mailbox_reader_lease where mailbox = ?',
          [id],
        ),
      ).toEqual([{ opened: true, expired: true }]);
      expect(await mailboxLine(f.ctx())).toMatchObject({ state: 'unknown', lastSeenAt: null });
      spare = worker(f, undefined, { leaseTiming: timing });
      await waitFor(async () => expect((await counts(f.ctx())).connected).toBe(1));
    } finally {
      await Promise.all([old.stop(), spare?.stop()]);
    }
  });

  it('row 50, row 63: a different holder rejects the old FETCH before the hook runs', async () => {
    const box = await addMailbox(f);
    const release = Promise.withResolvers<void>();
    const ready = Promise.withResolvers<void>();
    const old = worker(f, (client) => {
      client.uidNext = 102;
      client.reply = async function* (_range, query) {
        if (query.size) yield { uid: 101, size: body.length };
        else {
          ready.resolve();
          await release.promise;
          yield { uid: 101, source: body };
        }
      };
    });
    const next = randomUUID();
    try {
      await ready.promise;
      await f.sql(
        `insert into mailbox_reader_lease values (?, ?, now() + interval '20 seconds', true)
          on conflict (mailbox) do update set holder = excluded.holder, expires_at = excluded.expires_at, opened = true`,
        [box.id, next],
      );
      release.resolve();
      await waitFor(() => expect(old.clients[0]?.closed).toBe(true));
      expect(await stateOf(f, box.id)).toMatchObject({ last: 100 });
      expect(await f.sql('select key from notification_inbound')).toEqual([]);
      await old.stop();
      expect(hook).not.toHaveBeenCalled();
      expect(
        await f.sql('select holder, opened from mailbox_reader_lease where mailbox = ?', [box.id]),
      ).toEqual([{ holder: next, opened: true }]);
    } finally {
      release.resolve();
      await old.stop();
    }
  });

  it.each(['STATUS', 'reopen'] as const)(
    'row 48: same-epoch UIDNEXT regression during %s preserves the cursor',
    async (stage) => {
      const box = await addMailbox(f);
      const run = worker(f, (client, index) => {
        client.uidNext = index ? 100 : 101;
      });
      try {
        await waitFor(() => expect(run.clients[0]?.pendingIdle).toBeDefined());
        if (stage === 'STATUS') run.clients[0]?.exists(100);
        else {
          run.clients[0]?.close();
          await waitFor(() => expect(run.retries.asked).toHaveLength(1));
          await run.retries.wake();
        }
        await waitFor(() => expect(run.retries.asked).toHaveLength(stage === 'STATUS' ? 1 : 2));
        expect(await stateOf(f, box.id)).toMatchObject({
          last: 100,
          epoch: '1',
          reason: 'retrying',
        });
        expect(run.clients.at(-1)?.closed).toBe(true);
        expect(run.clients.flatMap((client) => client.reads)).toEqual([]);
      } finally {
        await run.stop();
      }
    },
  );
});
