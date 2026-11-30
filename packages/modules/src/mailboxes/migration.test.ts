import { migrateDown, migrateUp } from '@buffcore/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fixture, start } from './test/fixture.ts';

describe('the mailboxes migration', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await start();
  });
  afterAll(() => f.close());

  it('row 48: goes up, down and up again, and accepts the full UID range', async () => {
    const em = f.t.app.orm.em.fork();
    const sets = f.t.app.migrationSets();
    const table = async () =>
      (
        await em.execute<{ n: number }[]>(
          "select count(*)::int as n from information_schema.tables where table_name = 'mailbox_connection'",
        )
      )[0]?.n;
    expect(await table()).toBe(1);
    expect(await migrateDown(em, sets)).toBe('mailboxes/0003-lease');
    expect(await migrateDown(em, sets)).toBe('mailboxes/0002-reader');
    expect(await migrateDown(em, sets)).toBe('mailboxes/0001-init');
    expect(await table()).toBe(0);
    expect(await migrateUp(em, sets)).toEqual([
      'mailboxes/0001-init',
      'mailboxes/0002-reader',
      'mailboxes/0003-lease',
    ]);
    expect(await table()).toBe(1);
    const insert = (address: string, state: string) =>
      em.execute(
        `insert into mailbox_connection (id, mail_address, login_name, secret_kind, login_secret, state, created_at)
         values (gen_random_uuid(), ?, 'x', 'password', 'x', ?, now())`,
        [address, state],
      );
    await insert('a@b.example', 'connected');
    await em.execute("update mailbox_connection set last_uid = 4294967295, uid_validity = '1'");
    expect(await migrateDown(em, sets)).toBe('mailboxes/0003-lease');
    expect(await migrateDown(em, sets)).toBe('mailboxes/0002-reader');
    expect(await em.execute('select last_uid, uid_validity from mailbox_connection')).toEqual([
      { last_uid: null, uid_validity: null },
    ]);
    expect(await migrateUp(em, sets)).toEqual(['mailboxes/0002-reader', 'mailboxes/0003-lease']);
    await em.execute('update mailbox_connection set last_uid = 4294967295');
    await expect(insert('a@b.example', 'connected')).rejects.toThrow(); // unique address
    await expect(insert('c@b.example', 'plain')).rejects.toThrow(); // a state outside the four
    await em.execute(`insert into mailbox_reader_lease
      select id, gen_random_uuid(), now() + interval '30 seconds', true from mailbox_connection`);
    expect(await em.execute('select holder from mailbox_reader_lease')).toHaveLength(1);
    await em.execute('delete from mailbox_connection');
    expect(await em.execute('select holder from mailbox_reader_lease')).toEqual([]);
  });
});
