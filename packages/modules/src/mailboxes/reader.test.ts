import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type InboundMail, onInboundMail } from '../notifications/inbound-points.ts';
import { mailboxSeenKey } from '../notifications/inbound-seen.ts';
import { ADDRESS, type Fixture, start } from './test/fixture.ts';
import { addMailbox, stateOf, waitFor, worker } from './test/reader.ts';

const raw = (uid: number) => Buffer.from(`Message-ID: <${uid}@example.test>\r\n\r\nMail\r\n`);

describe('the mailbox inbound seam', () => {
  let f: Fixture;
  const arrivals: InboundMail[] = [];
  let throws = false;
  let hookCalls = 0;

  beforeAll(async () => {
    f = await start({ maxMailBytes: 1_000 }, [
      onInboundMail.add(async (ctx, mail) => {
        hookCalls++;
        await ctx.em.execute('insert into test_handoff values (?)', [mail.messageId]);
        if (throws) throw new Error('a hook error with private content');
        arrivals.push(mail);
      }),
    ]);
    await f.sql('create table test_handoff(id text)');
  });

  beforeEach(async () => {
    await f.sql(
      'truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events, test_handoff',
    );
    arrivals.length = 0;
    throws = false;
    hookCalls = 0;
  });

  afterAll(() => f.close());

  it('row 47: a forced cursor-write failure rolls back the hook, claim and event', async () => {
    const box = await addMailbox(f);
    await f.sql(`create function refuse_cursor() returns trigger language plpgsql as $$
      begin if new.last_uid > old.last_uid then raise exception 'fixture'; end if; return new; end $$`);
    await f.sql(
      'create trigger refuse_cursor before update on mailbox_connection for each row execute function refuse_cursor()',
    );
    const run = worker(f, (client) => {
      client.uidNext = 102;
      client.reply = async function* (_range, query) {
        yield query.size ? { uid: 101, size: raw(101).length } : { uid: 101, source: raw(101) };
      };
    });
    try {
      await waitFor(() => expect(run.retries.asked).toHaveLength(1));
      expect(hookCalls).toBe(1);
      expect(await stateOf(f, box.id)).toMatchObject({ last: 100 });
      expect(await f.sql('select * from test_handoff')).toEqual([]);
      expect(await f.sql('select state, attempts from notification_inbound')).toEqual([
        { state: 'failed', attempts: 1 },
      ]);
      expect(await f.sql("select id from events where name = 'inbound_mail_received'")).toEqual([]);
      await f.sql('drop trigger refuse_cursor on mailbox_connection');
      await run.retries.wake();
      await waitFor(async () => expect(await stateOf(f, box.id)).toMatchObject({ last: 101 }));
      expect(await f.sql('select * from test_handoff')).toHaveLength(1);
    } finally {
      await run.stop();
      await f.sql('drop trigger if exists refuse_cursor on mailbox_connection');
      await f.sql('drop function refuse_cursor()');
    }
  });

  it('row 48: two mailboxes sharing epoch and UID each deliver once', async () => {
    const boxes = await Promise.all([
      addMailbox(f),
      addMailbox(f, { address: 'second@example.test' }),
    ]);
    const run = worker(f, (client) => {
      client.uidNext = 102;
      client.reply = async function* (_range, query) {
        yield query.size ? { uid: 101, size: raw(101).length } : { uid: 101, source: raw(101) };
      };
    });
    try {
      await waitFor(async () => {
        for (const { id } of boxes)
          expect(await stateOf(f, id)).toMatchObject({ last: 101, epoch: '1' });
      });
      expect(arrivals.flatMap(({ envelopeTo }) => envelopeTo).sort()).toEqual(
        [ADDRESS, 'second@example.test'].sort(),
      );
      expect(await f.sql('select key from notification_inbound')).toHaveLength(2);
    } finally {
      await run.stop();
    }
  });

  it('row 46: four simultaneous bodies hold the fifth mailbox behind a read barrier', async () => {
    for (let index = 0; index < 5; index++)
      await addMailbox(f, { address: `barrier-${index}@example.test` });
    const release = Promise.withResolvers<void>();
    let started = 0;
    const run = worker(f, (client) => {
      client.uidNext = 102;
      client.reply = async function* (_range, query) {
        if (query.size) yield { uid: 101, size: raw(101).length };
        else {
          started++;
          await release.promise;
          yield { uid: 101, source: raw(101) };
        }
      };
    });
    try {
      await waitFor(() => expect(started).toBeGreaterThanOrEqual(4));
      await waitFor(() => expect(run.clients).toHaveLength(5));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(started).toBe(4);
      release.resolve();
      await waitFor(() => expect(started).toBe(5));
    } finally {
      release.resolve();
      await run.stop();
    }
  });

  it('row 45: skips from metadata and counts actual bytes up to the limit plus one', async () => {
    const box = await addMailbox(f);
    const run = worker(f, (client) => {
      client.uidNext = 104;
      client.reply = async function* (range, query) {
        if (query.size) {
          yield { uid: 101, size: 1001 };
          yield { uid: 102, size: 10 }; // A large body with a false size field.
          yield { uid: 103, size: raw(103).length };
        } else if (range === '102') {
          expect(query.source).toEqual({ start: 0, maxLength: 1001 });
          expect(client.literalLimit).toBe(1001);
          yield { uid: 102, source: Buffer.alloc(1001, 1) };
        } else if (range === '103') {
          yield { uid: 103, source: raw(103) };
        }
      };
    });
    try {
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({ last: 103, reason: 'size' }),
      );
      expect(run.clients[0]?.reads.map(({ range }) => range)).toEqual(['101:103', '102', '103']);
      expect(arrivals).toHaveLength(1);
      expect(arrivals[0]).toMatchObject({
        service: 'mailbox',
        envelopeTo: [ADDRESS],
        verdicts: { spam: 'unknown', virus: 'unknown' },
        messageId: '<103@example.test>',
      });
      expect(arrivals[0]?.raw.bytes()).toEqual(raw(103));
      expect(JSON.stringify(arrivals[0]?.raw)).toBe('"[redacted]"');
    } finally {
      await run.stop();
    }
  });

  it('row 46: a backlog of 100,000 asks only for one finite 50-UID window at a time', async () => {
    const box = await addMailbox(f);
    const third = Promise.withResolvers<void>();
    const run = worker(f, (client) => {
      client.uidNext = 100_101;
      client.reply = async function* (range, query) {
        if (!query.size || range === '201:250') {
          third.resolve();
          return new Promise<void>((resolve) => client.once('close', resolve));
        }
        const [first, last] = range.split(':').map(Number);
        expect((last ?? 0) - (first ?? 0) + 1).toBe(50);
        for (let uid = first ?? 0; uid <= (last ?? 0); uid++) yield { uid, size: 1001 };
      };
    });
    try {
      await third.promise;
      expect(run.clients[0]?.reads.map(({ range }) => range)).toEqual([
        '101:150',
        '151:200',
        '201:250',
      ]);
      expect(await stateOf(f, box.id)).toMatchObject({ last: 200 });
    } finally {
      await run.stop();
    }
  });

  it('row 46: bounds unsolicited rows even when a peer ignores the finite UID window', async () => {
    const box = await addMailbox(f);
    let sent = 0;
    const run = worker(f, (client) => {
      client.uidNext = 100_101;
      client.reply = async function* () {
        for (let i = 0; i < 100_000; i++) {
          sent++;
          yield { uid: 101 };
        }
      };
    });
    try {
      await waitFor(() => expect(run.retries.asked).toHaveLength(1));
      expect(sent).toBe(101);
      expect(await stateOf(f, box.id)).toMatchObject({ last: 100, reason: 'retrying' });
    } finally {
      await run.stop();
    }
  });

  it('row 47: the tagged reply and the transaction gate the cursor after a mid-FETCH drop', async () => {
    const box = await addMailbox(f);
    const run = worker(f, (client, index) => {
      client.uidNext = 103;
      client.reply = async function* (range, query) {
        if (query.size) {
          for (const uid of [102, 101])
            if (uid >= Number(range.split(':')[0])) yield { uid, size: raw(uid).length };
        } else {
          const uid = Number(range);
          yield { uid, source: raw(uid) };
          if (index === 0 && uid === 102) client.close();
        }
      };
    });
    try {
      await waitFor(() => expect(run.retries.asked).toEqual([5000]));
      expect(await stateOf(f, box.id)).toMatchObject({ last: 101, reason: 'retrying' });
      expect(arrivals.map(({ messageId }) => messageId)).toEqual(['<101@example.test>']);
      await run.retries.wake();
      await waitFor(async () => expect(await stateOf(f, box.id)).toMatchObject({ last: 102 }));
      expect(run.clients[1]?.reads.map(({ range }) => range)).toEqual(['102:102', '102']);
      expect(arrivals.map(({ messageId }) => messageId)).toEqual([
        '<101@example.test>',
        '<102@example.test>',
      ]);
      expect(await f.sql('select key from notification_inbound order by at')).toEqual([
        { key: mailboxSeenKey(box.id, '1', 101) },
        { key: mailboxSeenKey(box.id, '1', 102) },
      ]);
    } finally {
      await run.stop();
    }
    // Restart with a stale position to exercise R2's claim independently of the cursor.
    await f.sql('update mailbox_connection set last_uid = 101 where id = ?', [box.id]);
    const restarted = worker(f, (client) => {
      client.uidNext = 103;
      client.reply = async function* (_range, query) {
        yield query.size ? { uid: 102, size: raw(102).length } : { uid: 102, source: raw(102) };
      };
    });
    try {
      await waitFor(async () => expect(await stateOf(f, box.id)).toMatchObject({ last: 102 }));
      expect(hookCalls).toBe(2);
      expect(await f.sql('select id from test_handoff order by id')).toHaveLength(2);
    } finally {
      await restarted.stop();
    }
  });

  it('row 48: an epoch change resets to the new horizon and allows a reused UID', async () => {
    const box = await addMailbox(f);
    const run = worker(f, (client, index) => {
      client.uidNext = index === 0 ? 103 : 101;
      client.uidValidity = index === 0 ? 1n : 2n;
      client.reply = async function* (range, query) {
        if (query.size) yield { uid: 101, size: raw(101).length };
        else yield { uid: Number(range), source: raw(Number(range)) };
      };
    });
    try {
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({ last: 102, epoch: '1' }),
      );
      const previous = run.clients[0];
      if (!previous) throw new Error('missing reader');
      previous.uidValidity = 2n;
      previous.exists(101);
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({
          last: 100,
          epoch: '2',
          reason: 'uid_validity',
        }),
      );
      expect(previous.closed).toBe(true);
      expect(run.clients[1]?.reads).toEqual([]);
      run.clients[1]?.exists(102);
      await waitFor(async () =>
        expect(await stateOf(f, box.id)).toMatchObject({ last: 101, epoch: '2' }),
      );
      expect(hookCalls).toBe(2);
      expect(await f.sql('select key from notification_inbound order by at')).toEqual([
        { key: mailboxSeenKey(box.id, '1', 101) },
        { key: mailboxSeenKey(box.id, '2', 101) },
      ]);
    } finally {
      await run.stop();
    }
  });

  it('row 52: five throwing hook attempts roll back and produce exactly one refusal event', async () => {
    const box = await addMailbox(f);
    throws = true;
    const run = worker(f, (client) => {
      client.uidNext = 102;
      client.reply = async function* (_range, query) {
        yield query.size ? { uid: 101, size: raw(101).length } : { uid: 101, source: raw(101) };
      };
    });
    try {
      for (let attempt = 1; attempt < 5; attempt++) {
        await waitFor(() => expect(run.retries.asked).toHaveLength(attempt));
        expect(await stateOf(f, box.id)).toMatchObject({ last: 100 });
        await run.retries.wake();
      }
      await waitFor(async () => expect(await stateOf(f, box.id)).toMatchObject({ last: 101 }));
      expect(run.retries.asked).toEqual([5000, 30_000, 120_000, 600_000]);
      expect(hookCalls).toBe(5);
      expect(await f.sql('select id from test_handoff')).toEqual([]);
      expect(await f.sql("select props from events where name like 'inbound_mail_%'")).toEqual([
        { props: { service: 'mailbox', kind: 'gave_up' } },
      ]);
    } finally {
      await run.stop();
    }
  });
});
