import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Resolver, validateHeaders } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, disconnect } from './connect.ts';
import { list } from './list.ts';
import { MailboxRefused } from './refusal.ts';
import { send } from './send.ts';
import {
  ACCOUNT,
  ADDRESS,
  connectInput,
  type Fixture,
  fakeMail,
  LOGIN,
  libraryError,
  logged,
  mail,
  member,
  PASSWORD,
  resolver,
  start,
} from './test/fixture.ts';

const ip = (...octets: number[]) => octets.join('.');
const reasonOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'passed',
    (error: unknown) => (error instanceof MailboxRefused ? error.reason : `other: ${error}`),
  );

describe('sending as a mailbox', () => {
  let f: Fixture;
  const dns = resolver();
  const lib = fakeMail(dns);
  const row = async () =>
    (
      await f.sql<{ state: string; reason: string | null; checked_at: Date | null }>(
        'select state, reason, checked_at from mailbox_connection',
      )
    )[0];
  /** A mailbox connected through the stand-in; the counters start again from zero. */
  async function connected(extra = {}) {
    const { id } = await connect(lib.deps, f.ctx(member), connectInput(extra));
    lib.seen.options.length = lib.seen.sent.length = 0;
    lib.seen.closed = lib.seen.verified = 0;
    dns.asked.length = 0;
    lib.fail.send = lib.fail.verify = undefined;
    return id;
  }

  beforeAll(async () => {
    f = await start({ maxMailBytes: 2000 });
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
    lib.deps.resolver = dns;
  });

  it('row 31: a repeatable-read caller cannot send after a committed disconnect', async () => {
    const id = await connected();
    const ctx = f.ctx(member);
    await ctx.em.transactional(
      async (em) => {
        expect(
          await em.execute('select id from mailbox_connection where id = ?', [id]),
        ).toHaveLength(1);
        expect(await disconnect(f.ctx(member), id)).toEqual({ disconnected: true });
        await expect(send(lib.deps, { ...ctx, em }, id, mail)).rejects.toMatchObject({
          reason: 'unavailable',
        });
        expect(lib.seen.options).toEqual([]);
      },
      { isolationLevel: 'repeatable read' },
    );
  });

  it('row 31: disconnect during host resolution prevents opening the SMTP transport', async () => {
    const id = await connected();
    lib.deps.resolver = async (host) => {
      await disconnect(f.ctx(member), id);
      return dns(host);
    };
    await expect(send(lib.deps, f.ctx(member), id, mail)).rejects.toMatchObject({
      reason: 'unavailable',
    });
    expect(lib.seen.options).toEqual([]);
  });

  it('sends one mail, returns the Message-ID it made and sets when it last worked', async () => {
    const id = await connected();
    const before = await row();
    const messageId = await send(lib.deps, f.ctx(member), id, mail);
    expect(messageId).toMatch(/^<[0-9a-f-]{36}@mail\.example\.com>$/);
    expect(lib.seen.sent).toHaveLength(1);
    expect(lib.seen.sent[0]).toMatchObject({
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      messageId,
    });
    expect(new Date(String((await row())?.checked_at)).getTime()).toBeGreaterThanOrEqual(
      new Date(String(before?.checked_at)).getTime(),
    );
  });

  it('row 1: the host is looked up and guarded again on every send', async () => {
    const id = await connected();
    await send(lib.deps, f.ctx(member), id, mail);
    await send(lib.deps, f.ctx(member), id, mail);
    expect(dns.asked).toEqual(['smtp.example.com', 'smtp.example.com']);
  });

  it('row 2: the library gets the checked IP and the typed name only as the TLS name; one lookup', async () => {
    const id = await connected();
    let calls = 0;
    const once: Resolver = async () => {
      if (++calls > 1) throw new Error('a second lookup');
      return [{ address: '8.8.8.8', family: 4 }];
    };
    lib.deps.resolver = once;
    await send(lib.deps, f.ctx(member), id, mail);
    expect(calls).toBe(1);
    const options = lib.seen.options[0];
    expect([options?.host, options?.port, options?.servername]).toEqual([
      '8.8.8.8',
      587,
      'smtp.example.com',
    ]);
    expect(options?.tls).toMatchObject({
      servername: 'smtp.example.com',
      rejectUnauthorized: true,
    });
    const named = Object.entries(options ?? {}).filter(([, v]) => v === 'smtp.example.com');
    expect(named.map(([k]) => k)).toEqual(['servername']); // no other option carries the name
    // an IP typed as the host: no name anywhere
    await f.sql('delete from mailbox_connection');
    lib.deps.resolver = dns;
    const literal = await connected({ smtp: { host: '8.8.4.4', port: 465, security: 'tls' } });
    await send(lib.deps, f.ctx(member), literal, mail);
    expect(dns.asked).toEqual([]);
    expect(lib.seen.options[0]?.host).toBe('8.8.4.4');
    expect(lib.seen.options[0]).not.toHaveProperty('servername');
    expect(lib.seen.options[0]?.tls).not.toHaveProperty('servername');
  });

  it('row 6: the security is tls or starttls in every environment, never plain', async () => {
    for (const security of ['none', 'ssl', 'TLS', '', undefined, 1] as never[])
      expect([
        security,
        await reasonOf(
          connect(
            lib.deps,
            f.ctx(member),
            connectInput({ smtp: { host: 'smtp.example.com', port: 587, security } }),
          ),
        ),
      ]).toEqual([security, 'tls']);
    expect(
      await reasonOf(connect(lib.deps, f.ctx(member), connectInput({ smtp: null } as never))),
    ).toBe('name');
    await connected({ smtp: { host: 'smtp.example.com', port: 465, security: 'tls' } });
    await f.sql('delete from mailbox_connection');
    await connected();
    await send(
      lib.deps,
      f.ctx(member),
      (await f.sql<{ id: string }>('select id from mailbox_connection'))[0]?.id ?? '',
      mail,
    );
    expect(lib.seen.options[0]).toMatchObject({
      secure: false,
      requireTLS: true,
      ignoreTLS: false,
    });
    // no branch on the environment, nothing that relaxes a certificate or the encryption
    const dir = import.meta.dirname;
    for (const file of readdirSync(dir).filter(
      (n) => n.endsWith('.ts') && !n.endsWith('.test.ts'),
    )) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect([file, /APE_ENV|rejectUnauthorized:\s*false|ignoreTLS:\s*true/.test(text)]).toEqual([
        file,
        false,
      ]);
    }
  });

  it('row 6: a tls mailbox connects with secure set and requireTLS off', async () => {
    await connected({ smtp: { host: 'smtp.example.com', port: 465, security: 'tls' } });
    const id = (await f.sql<{ id: string }>('select id from mailbox_connection'))[0]?.id ?? '';
    await send(lib.deps, f.ctx(member), id, mail);
    expect(lib.seen.options[0]).toMatchObject({
      secure: true,
      requireTLS: false,
      ignoreTLS: false,
    });
  });

  it('row 38: mutating listed side settings cannot change the stored settings', async () => {
    const id = await connected({
      imap: { host: 'imap.example.com', port: 993, security: 'tls', folder: 'INBOX' },
    });
    const ctx = f.ctx(member);
    const [view] = await list(ctx, { account: ACCOUNT });
    if (!view?.smtp || !view.imap) expect.unreachable();
    Object.assign(view.smtp, { security: 'none' });
    view.imap.folder = 'Changed';
    await ctx.em.flush();
    const [stored] = await list(f.ctx(member), { account: ACCOUNT });
    expect(stored).toMatchObject({ smtp: { security: 'starttls' }, imap: { folder: 'INBOX' } });
    await send(lib.deps, f.ctx(member), id, mail);
    expect(lib.seen.options[0]).toMatchObject({ requireTLS: true });
  });

  it('row 6: an invalid stored security mode is refused before creating a transport', async () => {
    const id = await connected();
    for (const security of ['none', '', null]) {
      const corrupt = { ...connectInput().smtp, security };
      await f.sql('update mailbox_connection set smtp = ? where id = ?', [
        JSON.stringify(corrupt),
        id,
      ]);
      expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail))).toBe('tls');
    }
    expect(lib.seen.options).toEqual([]);
  });

  it('row 20: a subject, a name, a recipient or a Message-ID cannot carry a header', async () => {
    const id = await connected();
    const bad: Record<string, object> = {
      subject: { subject: 'a\r\nBcc: x@y.example' },
      nulSubject: { subject: 'a\0b' },
      fromName: { fromName: 'A\r\nBcc: x@y.example' },
      emptyName: { fromName: '\n\n' },
      toList: { to: 'a@b.example,c@d.example' },
      toBreak: { to: 'x@y.example\r\nBcc: z@y.example' },
      toName: { to: 'Name <a@b.example>' },
      replyBreak: { replyTo: 'a@b.example\r\nX-A: b' },
      replyList: { replyTo: 'not an address' },
      inReplyBreak: { inReplyTo: '<a@b.example>\r\nX-A: b' },
      inReplyShape: { inReplyTo: 'no-brackets@b.example' },
      references: { references: ['<a@b.example>', 'x'] },
      notText: { text: 5 },
    };
    for (const [name, change] of Object.entries(bad)) {
      expect([
        name,
        await reasonOf(send(lib.deps, f.ctx(member), id, { ...mail, ...change } as never)),
      ]).toEqual([name, 'name']);
    }
    expect(lib.seen.sent).toEqual([]);
    expect(lib.seen.options).toEqual([]);
    // the shared check is the one `mail.ts` runs for the providers
    expect(() => validateHeaders({ ...mail, subject: 'a\r\nb' })).toThrow();
    const good = await send(lib.deps, f.ctx(member), id, {
      ...mail,
      fromName: 'Zoë "Z" Quote',
      replyTo: 'r@b.example',
      inReplyTo: '<a@b.example>',
      references: ['<a@b.example>'],
    });
    expect(good).toContain('@');
    expect(lib.seen.sent[0]?.from).toEqual({ name: 'Zoë "Z" Quote', address: ADDRESS });
  });

  it('row 21: the sender is the mailbox; a caller cannot add a sender, recipients, headers or files', async () => {
    const id = await connected();
    const sneaky = {
      ...mail,
      from: 'boss@elsewhere.example.org',
      cc: 'c@x.example',
      bcc: 'b@x.example',
      headers: { 'X-A': 'b' },
      envelope: { from: 'boss@elsewhere.example.org', to: ['z@x.example'] },
      attachments: [{ path: 'C:/secret.txt' }],
      messageId: '<evil@x.example>',
      sender: 'boss@elsewhere.example.org',
      list: { unsubscribe: 'x' },
    };
    const messageId = await send(lib.deps, f.ctx(member), id, sneaky as never);
    const sent = lib.seen.sent[0];
    expect(Object.keys(sent ?? {}).sort()).toEqual([
      'envelope',
      'from',
      'html',
      'messageId',
      'subject',
      'text',
      'to',
    ]);
    expect(sent?.from).toBe(ADDRESS);
    expect(sent?.envelope).toEqual({ from: ADDRESS, to: [mail.to] });
    expect(sent?.messageId).toBe(messageId);
    expect(messageId).not.toContain('evil');
  });

  it('row 20: malformed references are refused before any lookup', async () => {
    const id = await connected();
    for (const references of [null, '<a@b.example>', {}, ['<a@b.example>', 1], Array(1)]) {
      expect(
        await reasonOf(send(lib.deps, f.ctx(member), id, { ...mail, references } as never)),
      ).toBe('name');
    }
    expect(dns.asked).toEqual([]);
    expect(lib.seen.options).toEqual([]);
  });

  it('row 22: one connection per mail, closed after it, on a failure too', async () => {
    const id = await connected();
    await send(lib.deps, f.ctx(member), id, mail);
    lib.fail.send = libraryError('EENVELOPE');
    await reasonOf(send(lib.deps, f.ctx(member), id, mail));
    lib.fail.send = undefined;
    await send(lib.deps, f.ctx(member), id, mail);
    expect([lib.seen.options.length, lib.seen.closed, lib.seen.sent.length]).toEqual([3, 3, 3]);
  });

  it('row 23: a mail over the ceiling, counted in bytes, is refused before any lookup', async () => {
    const id = await connected();
    const references = ['<a@b.example>', '<c@d.example>'];
    const exact = {
      ...mail,
      subject: '',
      html: 'é'.repeat(500),
      text: 'a'.repeat(1000 - Buffer.byteLength(mail.to) - Buffer.byteLength(references.join(' '))),
      references,
    };
    const over = { ...exact, text: `${exact.text}a` };
    expect(await reasonOf(send(lib.deps, f.ctx(member), id, over))).toBe('size');
    expect(dns.asked).toEqual([]);
    expect(await reasonOf(send(lib.deps, f.ctx(member), id, exact))).toBe('passed');
  });

  it('row 23: each caller-supplied header counts toward the byte ceiling', async () => {
    const id = await connected();
    const nearLimit = {
      ...mail,
      to: 'a@b.example',
      subject: '',
      html: '',
      text: 'x'.repeat(1989),
    };
    const cases = {
      to: 'aa@b.example',
      subject: '€',
      fromName: 'Zoë',
      replyTo: 'a@b.example',
      inReplyTo: `<${'x'.repeat(2000)}@b.example>`,
    };
    for (const [key, value] of Object.entries(cases)) {
      expect([
        key,
        await reasonOf(send(lib.deps, f.ctx(member), id, { ...nearLimit, [key]: value })),
      ]).toEqual([key, 'size']);
    }
    const references = ['<a@b.example>', '<c@d.example>'];
    const noSeparator = Buffer.byteLength(references.join(''));
    expect(
      await reasonOf(
        send(lib.deps, f.ctx(member), id, {
          ...nearLimit,
          text: nearLimit.text.slice(0, -noSeparator),
          references,
        }),
      ),
    ).toBe('size');
    expect(dns.asked).toEqual([]);
    expect(lib.seen.options).toEqual([]);
  });

  it('row 23: a reference separator exhausts the budget before reading the next entry', async () => {
    const id = await connected();
    const references = ['<a@b.example>', '<c@d.example>', '<e@f.example>'];
    const third = vi.fn(() => '<e@f.example>');
    Object.defineProperty(references, '2', { get: third });
    const bytes = Buffer.byteLength(mail.to + references.slice(0, 2).join(''));
    expect(
      await reasonOf(
        send(lib.deps, f.ctx(member), id, {
          ...mail,
          subject: '',
          html: '',
          text: 'x'.repeat(2000 - bytes),
          references,
        }),
      ),
    ).toBe('size');
    expect(third).not.toHaveBeenCalled();
    expect(dns.asked).toEqual([]);
  });

  it('row 24: the Message-ID is made here, one each, and the caller cannot choose it', async () => {
    const id = await connected();
    const first = await send(lib.deps, f.ctx(member), id, mail);
    const second = await send(lib.deps, f.ctx(member), id, {
      ...mail,
      messageId: '<mine@x.example>',
    } as never);
    expect(first).not.toBe(second);
    expect(second).toMatch(/^<[0-9a-f-]{36}@mail\.example\.com>$/);
  });

  it('row 30: a refused login or a refused host marks the mailbox; one bad recipient does not', async () => {
    for (const [code, reason] of [
      ['EENVELOPE', 'unavailable'],
      ['ETIMEDOUT', 'timeout'],
      ['ETLS', 'tls'],
      ['EMESSAGE', 'unavailable'],
    ] as const) {
      const id = await connected();
      lib.fail.send = libraryError(code);
      expect([code, await reasonOf(send(lib.deps, f.ctx(member), id, mail))]).toEqual([
        code,
        reason,
      ]);
      expect(await row()).toMatchObject({ state: 'connected', reason: null });
      await f.sql('delete from mailbox_connection');
    }
    for (const [answers, reason] of [
      [[ip(10, 0, 0, 5)], 'private'],
      [[], 'unresolved'],
    ] as const) {
      const id = await connected();
      lib.deps.resolver = resolver({ 'smtp.example.com': [...answers] });
      expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail))).toBe(reason);
      expect(await row()).toMatchObject(
        reason === 'private'
          ? { state: 'needs_attention', reason: 'private' }
          : { state: 'connected', reason: null },
      );
      await f.sql('delete from mailbox_connection');
      lib.deps.resolver = dns;
    }
    const id = await connected();
    for (const responseCode of [421, 432, 454, 499]) {
      lib.fail.send = Object.assign(libraryError('EAUTH'), { responseCode });
      expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail)), String(responseCode)).toBe(
        'unavailable',
      );
      expect(await row()).toMatchObject({ state: 'connected', reason: null });
    }
    lib.fail.send = Object.assign(new Error('no SMTP reply'), { code: 'EAUTH' });
    expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail))).toBe('unavailable');
    expect(await row()).toMatchObject({ state: 'connected', reason: null });
    for (const responseCode of [530, 534, 535]) {
      lib.fail.send = Object.assign(libraryError('EAUTH'), { responseCode });
      expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail)), String(responseCode)).toBe(
        'login',
      );
      expect(await row()).toMatchObject({ state: 'needs_attention', reason: 'login' });
      await f.sql("update mailbox_connection set state = 'connected', reason = null where id = ?", [
        id,
      ]);
    }
  });

  it('row 31: a mailbox that needs attention, is off or cannot send is not tried', async () => {
    const id = await connected();
    lib.fail.send = libraryError('EAUTH');
    await reasonOf(send(lib.deps, f.ctx(member), id, mail));
    lib.seen.options.length = dns.asked.length = 0;
    lib.fail.send = undefined;
    expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail))).toBe('login');
    await f.sql("update mailbox_connection set state = 'off', reason = null");
    expect(await reasonOf(send(lib.deps, f.ctx(member), id, mail))).toBe('unavailable');
    expect(
      await reasonOf(send(lib.deps, f.ctx(member), '01928c6e-0000-7000-8000-0000000000ee', mail)),
    ).toBe('unavailable');
    await f.sql('delete from mailbox_connection');
    const imapOnly = await connect(lib.deps, f.ctx(member), {
      ...connectInput(),
      smtp: undefined,
      imap: { host: 'imap.example.com', port: 993, security: 'tls' },
    } as never);
    dns.asked.length = lib.seen.sent.length = 0;
    expect(await reasonOf(send(lib.deps, f.ctx(member), imapOnly.id, mail))).toBe('unavailable');
    expect([lib.seen.options.length, dns.asked.length, lib.seen.sent.length]).toEqual([0, 0, 0]);
  });

  it('row 37: the library is built with no file or URL access, time limits and the mailbox domain as its name', async () => {
    const id = await connected();
    await send(lib.deps, f.ctx(member), id, mail);
    expect(lib.seen.options[0]).toMatchObject({
      disableFileAccess: true,
      disableUrlAccess: true,
      name: 'mail.example.com',
      auth: { user: LOGIN, pass: PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
  });

  it('writes a closed code to the log for a failed send, never the address, a host or the login', async () => {
    const id = await connected();
    const out = logged();
    lib.fail.send = libraryError('EAUTH');
    await reasonOf(send(lib.deps, f.ctx(member, { log: out.log as never }), id, mail));
    expect(out.text()).toContain('"reason":"login"');
    for (const secret of [PASSWORD, ADDRESS, 'smtp.example.com', LOGIN, '8.8.8.8'])
      expect(out.text()).not.toContain(secret);
  });
});
