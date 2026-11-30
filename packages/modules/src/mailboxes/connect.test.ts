import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, disconnect } from './connect.ts';
import { MAILBOX_REASONS, MailboxRefused } from './refusal.ts';
import {
  ACCOUNT,
  ADDRESS,
  connectInput,
  type Fixture,
  fakeMail,
  libraryError,
  member,
  OTHER_ACCOUNT,
  PASSWORD,
  pausedMail,
  resolver,
  start,
  stranger,
} from './test/fixture.ts';
import { FakeImap, factory, imapSide } from './test/imap.ts';
import { guardSide, IMAP_PORTS, SMTP_PORTS } from './transport.ts';

const ip = (...octets: number[]) => octets.join('.');
const reasonOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'passed',
    (error: unknown) => (error instanceof MailboxRefused ? error.reason : `other: ${error}`),
  );

describe('connecting a mailbox', () => {
  let f: Fixture;
  const rows = () => f.sql<{ n: number }>('select count(*)::int as n from mailbox_connection');
  const count = async () => (await rows())[0]?.n;
  const events = () =>
    f.sql<{ name: string; props: Record<string, unknown> }>(
      'select name, props from events order by at',
    );

  beforeAll(async () => {
    f = await start({ perAccount: 2, total: 3 });
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
    await f.sql('delete from events');
  });

  it('has the table its migration makes: the entity and the migration agree', async () => {
    const update = await f.t.app.orm.schema.getUpdateSchemaSQL({ wrap: false, dropTables: false });
    expect(update).not.toMatch(/mailbox_(connection|reader_lease)/);
  });

  it('stores each shape as connected after verifying its configured sides', async () => {
    const mail = fakeMail();
    const smtp = await connect(mail.deps, f.ctx(member), connectInput());
    expect([smtp.state, smtp.reason, smtp.checkedAt === null]).toEqual(['connected', null, false]);
    expect(mail.seen.verified).toBe(1);
    const imap = { host: 'imap.example.com', port: 993, security: 'tls' as const };
    const only = await connect(mail.deps, f.ctx(member), {
      ...connectInput({ address: 'two@mail.example.com' }),
      smtp: undefined,
      imap,
    } as never);
    expect([only.state, only.checkedAt, only.imap?.folder]).toEqual([
      'connected',
      expect.any(String),
      'INBOX',
    ]);
    expect(mail.seen.verified).toBe(1); // nothing to verify for an IMAP-only mailbox
    expect(mail.seen.closed).toBe(mail.seen.options.length);
  });

  it('row 44: a missing IMAP folder closes the connection and leaves no row or event', async () => {
    const mail = fakeMail();
    const client = new FakeImap();
    client.mailboxOpen = async () => {
      throw Object.assign(new Error(PASSWORD), { responseStatus: 'NO' });
    };
    mail.deps.createImap = factory(() => client);
    await expect(
      connect(mail.deps, f.ctx(member), connectInput({ imap: imapSide })),
    ).rejects.toMatchObject({ reason: 'unavailable', message: 'unavailable' });
    expect(client.closed).toBe(true);
    expect(await count()).toBe(0);
    expect(await events()).toEqual([]);
  });

  it('row 1: every host, IMAP and SMTP, is looked up and guarded on every connect', async () => {
    const dns = resolver();
    const mail = fakeMail(dns);
    const imap = { host: 'imap.example.com', port: 993, security: 'tls' as const };
    await connect(mail.deps, f.ctx(member), connectInput({ imap }));
    expect([...dns.asked].sort()).toEqual(['imap.example.com', 'smtp.example.com']);
    const inside = resolver({ 'imap.example.com': [ip(10, 1, 2, 3)] });
    const refusing = fakeMail(inside);
    const reason = await reasonOf(
      connect(refusing.deps, f.ctx(member), connectInput({ address: 'b@mail.example.com', imap })),
    );
    expect(reason).toBe('private'); // the SMTP host was fine; the IMAP host decided
    expect(refusing.seen.options).toEqual([]);
    expect(await count()).toBe(1);
  });

  it('row 3: only the mail ports pass, and a refused port is refused before any lookup', async () => {
    expect([...IMAP_PORTS]).toEqual([143, 993]);
    expect([...SMTP_PORTS]).toEqual([25, 465, 587]);
    const dns = resolver();
    const mail = fakeMail(dns);
    const imap = (port: number) => ({ host: 'imap.example.com', port, security: 'tls' as const });
    const smtp = (port: number) => ({ host: 'smtp.example.com', port, security: 'tls' as const });
    for (const port of [0, 22, 80, 110, 143, 993, 2525, 65536, 1.5, Number.NaN]) {
      expect([
        port,
        await reasonOf(connect(mail.deps, f.ctx(member), connectInput({ smtp: smtp(port) }))),
      ]).toEqual([port, 'port']);
    }
    for (const port of [25, 110, 465, 587, 995, 8080]) {
      const input = { ...connectInput(), smtp: undefined, imap: imap(port) } as never;
      expect([port, await reasonOf(connect(mail.deps, f.ctx(member), input))]).toEqual([
        port,
        'port',
      ]);
    }
    expect(dns.asked).toEqual([]);
    expect(mail.seen.options).toEqual([]);
    for (const port of [25, 465, 587]) {
      await f.sql('delete from mailbox_connection');
      expect(
        await reasonOf(connect(mail.deps, f.ctx(member), connectInput({ smtp: smtp(port) }))),
      ).toBe('passed');
    }
  });

  it('row 4: a host that resolves inside, in either order, is private and never reaches the library', async () => {
    for (const answers of [
      [ip(10, 0, 0, 1)],
      ['127.0.0.1', '8.8.8.8'],
      ['8.8.8.8', ip(192, 168, 1, 1)],
    ]) {
      const mail = fakeMail(resolver({ 'smtp.example.com': answers }));
      expect(await reasonOf(connect(mail.deps, f.ctx(member), connectInput()))).toBe('private');
      expect(mail.seen.options).toEqual([]);
    }
    expect(await count()).toBe(0);
  });

  it('row 5: a host that does not resolve is unresolved, a slow one is a timeout', async () => {
    const mail = fakeMail(resolver({ 'smtp.example.com': [] }));
    expect(await reasonOf(connect(mail.deps, f.ctx(member), connectInput()))).toBe('unresolved');
    vi.useFakeTimers();
    try {
      const hang = {
        createTransport: mail.deps.createTransport,
        resolver: () => new Promise<never>(() => undefined),
      };
      const pending = reasonOf(guardSide(hang, { host: 'smtp.example.com', port: 587 }, [587]));
      await vi.advanceTimersByTimeAsync(5001);
      expect(await pending).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
    expect(await count()).toBe(0);
  });

  it('row 10: disconnecting deletes the row and is idempotent; another account is forbidden', async () => {
    const mail = fakeMail();
    const { id } = await connect(mail.deps, f.ctx(member), connectInput());
    await expect(disconnect(f.ctx(stranger), id)).rejects.toMatchObject({ status: 403 });
    await expect(disconnect(f.ctx(null), id)).rejects.toMatchObject({ status: 403 });
    expect(await count()).toBe(1);
    expect(await disconnect(f.ctx(member), id)).toEqual({ disconnected: true });
    expect(await count()).toBe(0);
    expect(await disconnect(f.ctx(member), id)).toEqual({ disconnected: false });
    expect(await disconnect(f.ctx(member), '01928c6e-0000-7000-8000-0000000000ee')).toEqual({
      disconnected: false,
    });
    expect((await events()).map((e) => e.name)).toEqual([
      'mailbox_connected',
      'mailbox_disconnected',
    ]);
  });

  it('row 14: one account stops at its limit, with nothing tried at the mail server', async () => {
    const mail = fakeMail();
    await connect(mail.deps, f.ctx(member), connectInput({ address: 'a@mail.example.com' }));
    await connect(mail.deps, f.ctx(member), connectInput({ address: 'b@mail.example.com' }));
    const tried = mail.seen.options.length;
    expect(
      await reasonOf(
        connect(mail.deps, f.ctx(member), connectInput({ address: 'c@mail.example.com' })),
      ),
    ).toBe('limit');
    expect(mail.seen.options.length).toBe(tried);
    expect(
      await reasonOf(
        connect(
          mail.deps,
          f.ctx(stranger),
          connectInput({ account: OTHER_ACCOUNT, address: 'c@mail.example.com' }),
        ),
      ),
    ).toBe('passed');
  });

  it('row 15: the mailboxes in all stop at the global limit', async () => {
    const mail = fakeMail();
    for (const [account, address] of [
      [ACCOUNT, 'a'],
      [ACCOUNT, 'b'],
      [OTHER_ACCOUNT, 'c'],
    ] as const)
      await connect(
        mail.deps,
        f.ctx(),
        connectInput({ account, address: `${address}@mail.example.com` }),
      );
    expect(
      await reasonOf(
        connect(mail.deps, f.ctx(), connectInput({ account: null, address: 'd@mail.example.com' })),
      ),
    ).toBe('limit');
    expect(await count()).toBe(3);
  });

  it.each([
    { limit: 'per-account', existing: [ACCOUNT], competing: [ACCOUNT, ACCOUNT], total: 2 },
    { limit: 'global', existing: [null, null], competing: [ACCOUNT, OTHER_ACCOUNT], total: 3 },
  ])(
    'row 16: the $limit limit is enforced after both connects pass the pre-check',
    async ({ existing, competing, total }) => {
      const readyMail = fakeMail();
      const input = (account: string | null, n: number) =>
        connectInput({ account, address: `box${n}@mail.example.com` });
      for (const [index, account] of existing.entries())
        await connect(readyMail.deps, f.ctx(), input(account, index));
      const paused = pausedMail(2);
      const pending = competing.map((account, index) =>
        reasonOf(connect(paused.deps, f.ctx(), input(account, existing.length + index))),
      );
      try {
        await Promise.race([
          paused.ready,
          ...pending.map((answer) => answer.then(() => expect.unreachable())),
        ]);
      } finally {
        paused.resume();
        await Promise.all(pending);
      }
      expect((await Promise.all(pending)).sort()).toEqual(['limit', 'passed']);
      expect(await count()).toBe(total);
    },
  );

  it('row 41: connect reads the IMAP settings once, including the folder', async () => {
    let reads = 0;
    const input = {
      ...connectInput(),
      get imap() {
        return {
          host: 'imap.example.com',
          port: 993,
          security: 'tls' as const,
          folder: ++reads === 1 ? 'Archive' : 'Different folder',
        };
      },
    };
    const connected = await connect(fakeMail().deps, f.ctx(member), input);
    expect(connected.imap?.folder).toBe('Archive');
    expect(reads).toBe(1);
  });

  it('row 17: the same mailbox twice, in any letter case, is refused', async () => {
    const mail = fakeMail();
    await connect(mail.deps, f.ctx(member), connectInput());
    expect(
      await reasonOf(
        connect(mail.deps, f.ctx(member), connectInput({ address: ADDRESS.toUpperCase() })),
      ),
    ).toBe('limit');
    expect(await count()).toBe(1);
  });

  it('row 18: an address that is not one plain address is refused', async () => {
    const mail = fakeMail();
    for (const address of [
      'a@b.example, c@d.example',
      'Name <a@b.example>',
      'a b@c.example',
      '',
      'x',
      'a@@b.example',
      'a@b.example\r\nBcc: x@y.example',
      `${'x'.repeat(250)}@b.example`,
      '<a@b.example>',
      'a@b.example;c@d.example',
    ]) {
      expect([
        address,
        await reasonOf(connect(mail.deps, f.ctx(member), connectInput({ address }))),
      ]).toEqual([address, 'name']);
    }
    expect(
      await reasonOf(connect(mail.deps, f.ctx(member), connectInput({ address: null as never }))),
    ).toBe('name');
    expect(mail.seen.options).toEqual([]);
    const ok = await connect(
      mail.deps,
      f.ctx(member),
      connectInput({ address: 'Mixed.Case@Mail.Example.com' }),
    );
    expect(ok.address).toBe('mixed.case@mail.example.com');
  });

  it('row 19: a login name or password that is empty, long or holds a line break is refused', async () => {
    const mail = fakeMail();
    for (const username of ['', 'a\nb', 'a\0b', 'x'.repeat(256), 7 as never])
      expect(await reasonOf(connect(mail.deps, f.ctx(member), connectInput({ username })))).toBe(
        'name',
      );
    for (const password of ['', 'a\nb', 'a\0b', 'x'.repeat(1025), undefined as never])
      expect(await reasonOf(connect(mail.deps, f.ctx(member), connectInput({ password })))).toBe(
        'login',
      );
    const neither = { ...connectInput(), smtp: undefined } as never;
    expect(await reasonOf(connect(mail.deps, f.ctx(member), neither))).toBe('name');
    expect(mail.seen.options).toEqual([]);
  });

  it('row 27: a refusal is a closed reason; its message is the reason and nothing is attached', async () => {
    const mail = fakeMail();
    mail.fail.verify = new Error(`weird ${PASSWORD} ${ADDRESS} smtp.example.com`);
    const error = await connect(mail.deps, f.ctx(member), connectInput()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailboxRefused);
    const refused = error as MailboxRefused;
    expect(refused.reason).toBe('unavailable');
    expect(MAILBOX_REASONS).toContain(refused.reason);
    expect([refused.message, refused.cause]).toEqual(['unavailable', undefined]);
    expect(Object.keys(refused).sort()).toEqual(['name', 'reason']);
    expect(JSON.stringify([refused.message, refused.stack?.split('\n')[0]])).not.toContain(
      PASSWORD,
    );
  });

  it('row 7, row 29: a failed login or TLS check stores nothing and closes its connection', async () => {
    const mail = fakeMail();
    mail.fail.verify = libraryError('EAUTH');
    expect(await reasonOf(connect(mail.deps, f.ctx(member), connectInput()))).toBe('login');
    for (const [code, reason] of [
      ['ETIMEDOUT', 'timeout'],
      ['ETLS', 'tls'],
      ['EREQUIRETLS', 'tls'],
      ['ECONNECTION', 'unavailable'],
    ] as const) {
      mail.fail.verify = libraryError(code);
      expect([code, await reasonOf(connect(mail.deps, f.ctx(member), connectInput()))]).toEqual([
        code,
        reason,
      ]);
    }
    mail.fail.verify = Object.assign(new Error('x'), {
      code: 'ESOCKET',
      originalCode: 'CERT_HAS_EXPIRED',
    });
    expect(await reasonOf(connect(mail.deps, f.ctx(member), connectInput()))).toBe('tls');
    expect(await count()).toBe(0);
    expect(await events()).toEqual([]);
    expect(mail.seen.closed).toBe(mail.seen.options.length);
  });
});
