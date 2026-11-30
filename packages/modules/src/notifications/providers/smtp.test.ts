import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { defineEmail } from '@buffcore/emails';
import { type Actor, defineModule, type OutgoingMail, sendMail } from '@buffcore/server';
import {
  actAs,
  createTestApp,
  drainJobs,
  queuedJobs,
  type TestApp,
} from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../../identity/auth.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { buffcoreModules } from '../../index.ts';
import { emailMode } from '../../ops/services.ts';
import { notificationKinds } from '../kinds.ts';
import en from '../locales/en.ts';
import es from '../locales/es.json' with { type: 'json' };
import { notify } from '../notify.ts';
import { SEND_JOB } from '../send.ts';
import { SMTP_SECURITY, smtp as smtpProvider, smtpService } from './smtp.ts';

/**
 * A fake SMTP server on `node:net`: EHLO (offering STARTTLS or not), AUTH PLAIN, MAIL, RCPT, DATA
 * and QUIT, answering as the test sets. It keeps every command line and every message's DATA.
 */
async function fakeSmtp() {
  const state = {
    lines: [] as string[],
    messages: [] as string[],
    auth: '235 2.7.0 Authentication successful',
    queued: 'A1B2C3D4' as string | null,
    starttls: false,
  };
  const server = createServer((socket) => {
    let data: string[] | null = null;
    let buffer = '';
    const say = (...lines: string[]) => socket.write(lines.map((l) => `${l}\r\n`).join(''));
    const answer = (line: string) => {
      if (data) {
        if (line !== '.') return void data.push(line);
        state.messages.push(data.join('\r\n'));
        data = null;
        return say(state.queued ? `250 2.0.0 Ok: queued as ${state.queued}` : '250 2.0.0 Ok');
      }
      state.lines.push(line);
      const verb = line.split(' ')[0]?.toUpperCase();
      if (verb === 'EHLO')
        return say(
          '250-fake.example.test',
          ...(state.starttls ? ['250-STARTTLS'] : []),
          '250 AUTH PLAIN',
        );
      if (verb === 'AUTH') return say(state.auth);
      if (verb === 'MAIL' || verb === 'RCPT' || verb === 'RSET') return say('250 2.1.0 Ok');
      if (verb === 'DATA') {
        data = [];
        return say('354 End data with <CR><LF>.<CR><LF>');
      }
      if (verb === 'QUIT') return void socket.end('221 2.0.0 Bye\r\n');
      return say('502 5.5.2 Command not implemented');
    };
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (let i = buffer.indexOf('\r\n'); i >= 0; i = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        answer(line);
      }
    });
    socket.on('error', () => {});
    say('220 fake.example.test ESMTP');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { state, port: String(port), close: () => new Promise((done) => server.close(done)) };
}

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

/** Made-up credentials: no mail server issued them. */
const USER = 'made-up-user';
const PASSWORD = 'made-up-password-0123';
const FROM = 'Test <hello@example.test>';
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const asOwner = actAs(owner);
const mia = { kind: 'member', id: MINIMAL.member.id } as const;

const hello = defineEmail<Record<string, never>>({
  key: 'test.hello',
  subject: () => 'Hello',
  Body: () => 'Hello there.',
});
const kinds = defineModule({
  key: 'testing',
  description: 'A kind to send.',
  contributes: [
    notificationKinds.add({ 'test.hello': { to: ['member'], channels: ['email'], email: hello } }),
  ],
});

describe('SMTP', () => {
  let t: TestApp;
  let smtp: Awaited<ReturnType<typeof fakeSmtp>>;
  const ctx = () => t.app.ctx({ actor: owner, locale: 'en' });
  const call = (method: 'POST' | 'PATCH', url: string, body?: object) =>
    t.server.inject({
      method,
      url: `/v1/admin/services/${url}`,
      headers: asOwner,
      ...(body ? { body } : {}),
    });
  const set = (fields: Record<string, string>) => call('PATCH', 'smtp', { fields });
  const rows = () =>
    t.app.orm.em
      .fork()
      .execute<{ status: string; reason: string | null; message_id: string | null }[]>(
        'select status, reason, message_id from notifications',
      );
  const sendHello = async () => {
    await notify(t.app.ctx(), 'test.hello', mia, {});
    await drainJobs(t.app);
  };
  /** Runs `work` as if this were another environment. */
  const asEnv = async <R>(APE_ENV: TestApp['app']['env']['APE_ENV'], work: () => Promise<R>) => {
    const env = t.app.env;
    t.app.env = { ...env, APE_ENV };
    try {
      return await work();
    } finally {
      t.app.env = env;
    }
  };

  beforeAll(async () => {
    smtp = await fakeSmtp();
    t = await createTestApp({ modules: [...buffcoreModules(product), kinds], product });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    const ready = { host: '127.0.0.1', port: smtp.port, security: 'none', from: FROM };
    const login = { user: USER, password: PASSWORD, replyTo: 'Help <help@example.test>' };
    expect((await set({ ...ready, ...login })).statusCode).toBe(200);
  });
  afterAll(async () => {
    if (t) {
      await closeAuth(t.app);
      await t.close();
    }
    await smtp?.close();
  });
  beforeEach(async () => {
    await t.app.orm.em.fork().execute('delete from notifications');
    smtp.state.lines.length = 0;
    smtp.state.messages.length = 0;
    smtp.state.auth = '235 2.7.0 Authentication successful';
    smtp.state.queued = 'A1B2C3D4';
  });

  it('is listed beside Resend with its security as a choice and its note', async () => {
    const list = await t.server.inject({ url: '/v1/admin/services', headers: asOwner });
    const row = list.json().items.find((s: { key: string }) => s.key === 'smtp');
    expect(row).toMatchObject({ channel: 'email', note: 'admin.services.notes.smtp', on: false });
    expect(row.fields.map((f: { key: string }) => f.key)).toEqual([
      'host',
      'port',
      'security',
      'user',
      'password',
      'from',
      'replyTo',
    ]);
    const choices = row.fields.map((f: { choices: unknown }) => f.choices);
    expect(choices).toEqual([null, null, [...SMTP_SECURITY], null, null, null, null]);
    expect(list.body).not.toContain(PASSWORD);
  });

  it('tests by sending to the Owner who runs it, logging in with AUTH PLAIN', async () => {
    const passed = (await call('POST', 'smtp/test')).json();
    expect(passed.lastTest).toMatchObject({ ok: true, reason: null });
    const plain = Buffer.from(`\0${USER}\0${PASSWORD}`).toString('base64');
    expect(smtp.state.lines).toContain(`AUTH PLAIN ${plain}`);
    expect(smtp.state.lines).toContain('RCPT TO:<owner@example.test>');
    expect(smtp.state.messages[0]).toMatch(/^Subject: A test email from test$/m);
  });

  it("keeps the server's reply as the test's reason, never the password", async () => {
    smtp.state.auth = '535 5.7.8 Authentication failed';
    const failed = (await call('POST', 'smtp/test')).json();
    expect(failed.lastTest).toEqual({
      at: expect.any(String),
      ok: false,
      reason: "SMTP didn't send the email (Invalid login: 535 5.7.8 Authentication failed)",
    });
    expect(JSON.stringify(failed)).not.toContain(PASSWORD);
    expect(smtp.state.messages).toEqual([]);
  });

  it("with STARTTLS required, fails against a server that doesn't offer it, before logging in", async () => {
    await set({ security: 'starttls' });
    const failed = (await call('POST', 'smtp/test')).json();
    expect(failed.lastTest).toMatchObject({ ok: false });
    expect(failed.lastTest.reason).toMatch(/STARTTLS/);
    expect(smtp.state.lines.some((l) => /^(AUTH|MAIL)/.test(l))).toBe(false);
    await set({ security: 'none' });
  });

  it("sends through SMTP once it's on, keeping the queue ID from the server's reply", async () => {
    expect((await call('POST', 'smtp/on')).statusCode).toBe(200);
    await sendHello();
    expect(await rows()).toEqual([{ status: 'sent', reason: null, message_id: 'A1B2C3D4' }]);
    expect(smtp.state.lines).toContain('MAIL FROM:<hello@example.test>');
    expect(smtp.state.lines).toContain('RCPT TO:<member@example.test>');
    const [message] = smtp.state.messages;
    expect(message).toMatch(/^Reply-To: Help <help@example\.test>$/m);
    expect(message).toMatch(/^Subject: Hello$/m);
    expect(t.app.outbox).toEqual([]);
    expect(await emailMode(ctx())).toBe('smtp');
  });

  it("makes the Message-ID from the send job's key, so a retry carries the same one", async () => {
    smtp.state.queued = null;
    await notify(t.app.ctx(), 'test.hello', mia, {});
    const [job] = await queuedJobs(t.app, SEND_JOB);
    await drainJobs(t.app);
    // The job's key is its ID, the same on every try (`ctx.job.key`).
    const id = `<${job?.id}@example.test>`;
    expect(job?.id).toBeTruthy();
    expect(smtp.state.messages[0]).toContain(`Message-ID: ${id}`);
    expect(await rows()).toEqual([{ status: 'sent', reason: null, message_id: id }]);
  });

  it('threads a reply through sendMail, with its reply address overriding the service', async () => {
    await sendMail(t.app, {
      to: 'reader@example.test',
      subject: 'Reply',
      html: '<p>Hi</p>',
      text: 'Hi',
      replyTo: 'thread@example.test',
      inReplyTo: '<parent@example.test>',
      references: ['<first@example.test>', '<parent@example.test>'],
    });
    const [message] = smtp.state.messages;
    expect(message).toMatch(/^Reply-To: thread@example\.test$/m);
    expect(message).toMatch(/^In-Reply-To: <parent@example\.test>$/m);
    expect(message).toMatch(/^References: <first@example\.test> <parent@example\.test>$/m);
  });

  it.each([
    [{}, []],
    [{ replyTo: 'thread@example.test' }, ['Reply-To: thread@example.test']],
    [{ inReplyTo: '<parent@example.test>' }, ['In-Reply-To: <parent@example.test>']],
    [{ references: ['<first@example.test>'] }, ['References: <first@example.test>']],
  ] as const)('omits SMTP headers that are not given: %j', async (headers, expected) => {
    await smtpProvider.send(
      t.app,
      {
        to: 'reader@example.test',
        subject: 'Hi',
        html: '<p>Hi</p>',
        text: 'Hi',
        ...headers,
      },
      { host: '127.0.0.1', port: smtp.port, security: 'none', from: FROM },
    );
    const message = smtp.state.messages[0] ?? '';
    const threading = message
      .split('\r\n')
      .filter((line) => /^(Reply-To|In-Reply-To|References):/.test(line));
    expect(threading).toEqual(expected);
  });

  it('refuses unsafe threading fields at sendMail before calling SMTP', async () => {
    const invalid: Partial<OutgoingMail>[] = [
      ...['\r', '\n', '\r\n'].flatMap((newline) => [
        { replyTo: `thread@example.test${newline}Bcc: other@example.test` },
        { inReplyTo: `<parent@example.test>${newline}Bcc: other@example.test` },
        { references: [`<parent@example.test>${newline}Bcc: other@example.test`] },
        { references: ['<first@example.test>', `<parent@example.test>${newline}`] },
      ]),
      { replyTo: 'a@example.test, b@example.test' },
      { replyTo: 'invalid' },
      { inReplyTo: 'parent@example.test' },
      { references: ['<missing-domain>'] },
    ];
    const provider = vi.spyOn(smtpProvider, 'send');
    try {
      for (const headers of invalid) {
        await expect(
          sendMail(t.app, {
            to: 'reader@example.test',
            subject: 'Hi',
            html: '<p>Hi</p>',
            text: 'Hi',
            ...headers,
          }),
        ).rejects.toThrow(Error);
      }
      expect(provider).not.toHaveBeenCalled();
      expect(smtp.state.lines).toEqual([]);
      expect(t.app.outbox).toEqual([]);
    } finally {
      provider.mockRestore();
    }
  });

  it('turns on only one email service at a time: Resend is refused while SMTP is on', async () => {
    await call('PATCH', 'resend', { fields: { apiKey: 're_made_up_0123456789', from: FROM } });
    const res = await call('POST', 'resend/on');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'channel_taken',
      details: { channel: 'email', service: 'smtp' },
      message: 'Only one service of this channel can be on at a time: turn off smtp first.',
    });
    // And the other way round, naming Resend.
    await call('POST', 'smtp/off');
    expect((await call('POST', 'resend/on')).statusCode).toBe(200);
    const taken = await call('POST', 'smtp/on');
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({
      code: 'channel_taken',
      details: { channel: 'email', service: 'resend' },
    });
    await call('POST', 'resend/off');
    expect((await call('POST', 'smtp/on')).statusCode).toBe(200);
  });

  it('refuses no security in production at turning on, testing and every send', async () => {
    const plain = 'With no security, SMTP sends only outside production: choose TLS or STARTTLS.';
    const refused = { code: 'service_refused', message: plain };
    const details = { service: 'smtp', reason: 'notifications.smtp.refused.plain' };
    await asEnv('production', async () => {
      await sendHello();
      expect(await rows()).toEqual([{ status: 'failed', reason: plain, message_id: null }]);
      for (const url of ['smtp/test', 'smtp/on']) {
        const res = await call('POST', url);
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ ...refused, details });
      }
      await call('POST', 'smtp/off');
      const on = await call('POST', 'smtp/on');
      expect(on.json()).toMatchObject({ ...refused, details });
    });
    expect(smtp.state.lines).toEqual([]);
    // Staging may send to a catcher.
    await asEnv('staging', async () => {
      expect((await call('POST', 'smtp/on')).statusCode).toBe(200);
      expect((await call('POST', 'smtp/test')).json().lastTest).toMatchObject({ ok: true });
    });
  });

  it("refuses a save that would leave the service that's on refused, naming the field", async () => {
    const res = await set({ port: '0' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'service_refused',
      details: { service: 'smtp', reason: 'notifications.smtp.refused.port' },
      message: 'The port must be a whole number from 1 to 65535.',
    });
    expect((await set({ password: '' })).json().details.reason).toBe(
      'notifications.smtp.refused.login',
    );
    expect((await set({ host: 'localhost' })).statusCode).toBe(200);
    await call('POST', 'smtp/off');
  });

  it('holds the field rules, each naming the field and never a value', () => {
    const ok = { host: 'mail.example.test', port: '587', security: 'starttls', from: FROM };
    const refuse = (fields: Record<string, string>, APE_ENV = 'test') =>
      smtpService.refuse?.({ ...ok, ...fields }, { APE_ENV });
    expect(refuse({})).toBeUndefined();
    expect(refuse({ user: USER, password: PASSWORD })).toBeUndefined();
    for (const port of ['1', '25', '465', '65535']) expect(refuse({ port })).toBeUndefined();
    for (const port of ['0', '65536', '1.5', '-25', ' 25', 'abc', '', '0000000025'])
      expect(refuse({ port })).toBe('notifications.smtp.refused.port');
    expect(refuse({ security: 'ssl' })).toBe('notifications.smtp.refused.security');
    expect(refuse({ user: USER })).toBe('notifications.smtp.refused.login');
    expect(refuse({ password: PASSWORD })).toBe('notifications.smtp.refused.login');
    expect(refuse({ security: 'none' }, 'production')).toBe('notifications.smtp.refused.plain');
    for (const env of ['development', 'staging', 'test'])
      expect(refuse({ security: 'none' }, env)).toBeUndefined();
    for (const security of ['tls', 'starttls'])
      expect(refuse({ security }, 'production')).toBeUndefined();
  });

  it('has every reason it can give in English and Spanish', () => {
    const reasons = ['port', 'security', 'login', 'plain'].map(
      (r) => `notifications.smtp.refused.${r}`,
    );
    for (const key of reasons) {
      expect(en).toHaveProperty([key]);
      expect(es).toHaveProperty([key]);
    }
  });
});
