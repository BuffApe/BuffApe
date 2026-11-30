import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import Fastify from 'fastify';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { App } from './app.ts';
import { AppError, errorBody } from './errors.ts';
import { devEmailRoutes, type OutgoingMail, sendMail } from './mail.ts';

const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
};

const thread = {
  replyTo: 'replies@example.test',
  inReplyTo: '<parent@example.test>',
  references: ['<first@example.test>', '<parent@example.test>'],
} as const;

/** Enough of an app for `sendMail`: its environment, outbox and the `server.sendMail` hook. */
function fakeApp(env: string, answer: string | null): App & { sent: OutgoingMail[] } {
  const sent: OutgoingMail[] = [];
  return {
    env: { APE_ENV: env },
    outbox: [],
    sent,
    log: { info: () => undefined },
    hooks: {
      first: async (_name: string, _app: App, m: OutgoingMail) => {
        sent.push(m);
        return answer;
      },
    },
  } as unknown as App & { sent: OutgoingMail[] };
}

describe('sendMail', () => {
  it('offers a typed unsubscribe field without a general headers field', () => {
    expectTypeOf<OutgoingMail['listUnsubscribe']>().toEqualTypeOf<
      { url: string; oneClick?: boolean } | undefined
    >();
    expectTypeOf<'headers'>().not.toExtend<keyof OutgoingMail>();
  });

  it.each([
    'https://example.test/unsubscribe',
    'https://example.test/unsubscribe?token=a%2Fb&source=mail',
    `https://example.test/${'a'.repeat(879)}`,
  ])('passes an unsubscribe URL unchanged to the service and outbox: %s', async (url) => {
    const app = fakeApp('test', null);
    const message = { ...mail, listUnsubscribe: { url, oneClick: true } };
    expect(await sendMail(app, message)).toBeNull();
    expect(app.sent).toEqual([message]);
    expect(app.outbox).toEqual([message]);
  });

  it.each([
    '',
    'http://example.test/unsubscribe',
    'javascript:alert(1)',
    'https:example.test/unsubscribe',
    'https://',
    'https://example.test/un subscribe',
    'https://example.test/unsubscribe>,<https://other.example.test/',
    'https://example.test/unsubscribe?token=%zz',
    'https://example.test/unsubscribe?token=%2',
    `https://example.test/${'a'.repeat(901)}`,
    ...['\r', '\n', '\r\n', '\0', '\t', '\u001f', '\u007f', '\u0085', '\u2028'].map(
      (control) => `https://example.test/unsubscribe?token=a${control}b`,
    ),
  ])('refuses an invalid unsubscribe URL before the service or outbox: %j', async (url) => {
    const app = fakeApp('test', null);
    await expect(sendMail(app, { ...mail, listUnsubscribe: { url } })).rejects.toMatchObject({
      code: 'validation_failed',
      status: 400,
      messageKey: 'core.mail.invalidListUnsubscribe',
    });
    expect(app.sent).toEqual([]);
    expect(app.outbox).toEqual([]);
  });

  it('localizes the unsubscribe URL error', async () => {
    const error = await sendMail(fakeApp('test', null), {
      ...mail,
      listUnsubscribe: { url: 'http://example.test/unsubscribe' },
    }).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(AppError);
    const { forLocale } = createI18n();
    expect(errorBody(forLocale('en'), error as AppError, 'request').message).toBe(
      'Enter a valid HTTPS unsubscribe URL.',
    );
    expect(errorBody(forLocale('es'), error as AppError, 'request').message).toBe(
      'Introduce una URL HTTPS válida para cancelar la suscripción.',
    );
  });

  it('passes threading fields unchanged to the service and test outbox', async () => {
    const message = { ...mail, ...thread };
    for (const answer of ['msg_123', null]) {
      const app = fakeApp('test', answer);
      expect(await sendMail(app, message)).toBe(answer);
      expect(app.sent).toEqual([message]);
      expect(app.outbox).toEqual(answer ? [] : [message]);
    }
  });

  it.each([
    ...['\r', '\n', '\r\n', ' ', ' ', '\u0085', '\t'].flatMap((newline) => [
      { replyTo: `replies@example.test${newline}Bcc: other@example.test` },
      { inReplyTo: `<parent@example.test>${newline}Bcc: other@example.test` },
      { references: [`<first@example.test>${newline}Bcc: other@example.test`] },
      { references: ['<first@example.test>', `<parent@example.test>${newline}`] },
    ]),
    ...[
      '',
      'invalid',
      'a@example.test,b@example.test',
      'a@example.test; b@example.test',
      'Name <a@example.test>',
    ].map((replyTo) => ({ replyTo })),
    ...[
      '',
      'parent@example.test',
      '<no-domain>',
      '<@example.test>',
      '<parent@>',
      '<a@b@c>',
      '<a b@example.test>',
      '<a@example.test> <b@example.test>',
      '<a,b@example.test>',
      '<"a"@example.test>',
    ].flatMap((id) => [{ inReplyTo: id }, { references: [id] }]),
  ])('refuses invalid headers before calling a service: %j', async (headers) => {
    const app = fakeApp('test', 'msg_123');
    const error = await sendMail(app, { ...mail, ...headers }).catch((error) => error);
    expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
    expect(app.sent).toEqual([]);
    expect(app.outbox).toEqual([]);
  });

  it('passes a display name unchanged to the service, the test outbox and development files', async () => {
    const message = { ...mail, fromName: 'Acme, "The Best" Co' };
    const app = fakeApp('test', null);
    await sendMail(app, message);
    expect(app.sent).toEqual([message]);
    expect(app.outbox).toEqual([message]);
    const dir = mkdtempSync(join(tmpdir(), 'buffcore-mail-'));
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      await sendMail(fakeApp('development', null), message);
      const file = join(dir, '.ape', 'emails');
      const [name] = readdirSync(file);
      expect(JSON.parse(readFileSync(join(file, name ?? ''), 'utf8')).fromName).toBe(
        message.fromName,
      );
    } finally {
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(['', '  ', '\r\n', 'x'.repeat(79), 7])(
    'refuses a bad display name before a service, the outbox or a file: %j',
    async (fromName) => {
      for (const env of ['test', 'development']) {
        const app = fakeApp(env, 'msg_123');
        const error = await sendMail(app, { ...mail, fromName } as OutgoingMail).catch((e) => e);
        expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
        expect(app.sent).toEqual([]);
        expect(app.outbox).toEqual([]);
      }
    },
  );

  const ACCOUNT = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';

  it('carries a lower-case UUID account on the mail unchanged', async () => {
    const app = fakeApp('test', 'msg_123');
    await sendMail(app, { ...mail, account: ACCOUNT });
    expect(app.sent).toEqual([{ ...mail, account: ACCOUNT }]);
  });

  it.each([
    '',
    'acme',
    'Reader@Example.Test',
    ACCOUNT.toUpperCase(),
    `${ACCOUNT}
`,
    ACCOUNT.slice(1),
    `${ACCOUNT}-extra`,
    7,
  ])(
    'refuses an account that is not an account ID, before a service or the outbox: %j',
    async (account) => {
      for (const env of ['test', 'development']) {
        const app = fakeApp(env, 'msg_123');
        const error = await sendMail(app, { ...mail, account } as OutgoingMail).catch((e) => e);
        expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
        expect(error.message).toBe('Email account must be an account ID');
        expect(app.sent).toEqual([]);
        expect(app.outbox).toEqual([]);
      }
    },
  );

  it.each(['to', 'from', 'fromName', 'subject'] as const)(
    'refuses CR, LF and NUL in %s before a service, the outbox or a file',
    async (field) => {
      for (const bad of ['a\rb', 'a\nb', 'a\0b', 'a\r\nBcc: x@y.z']) {
        const app = fakeApp('test', 'msg_123');
        const message = { ...mail, [field]: field === 'from' ? `a@example.test${bad}` : bad };
        const error = await sendMail(app, message).catch((e) => e);
        expect(error.message).toBe(`Email ${field} cannot contain CR, LF or NUL`);
        expect(app.sent).toEqual([]);
        expect(app.outbox).toEqual([]);
      }
    },
  );

  it.each([
    'Name <a@example.test>',
    'a@example.test, b@example.test',
    '"a b"@example.test',
    'a@',
    '@example.test',
    'a b@example.test',
    'a@exa mple.test',
    '',
  ])('refuses a from that is not one bare address: %j', async (from) => {
    const app = fakeApp('test', 'msg_123');
    await expect(sendMail(app, { ...mail, from })).rejects.toThrow('one bare email address');
    expect(app.sent).toEqual([]);
  });

  it('passes a bare from to the service, which decides whether its domain is allowed', async () => {
    const app = fakeApp('test', 'msg_123');
    const message = { ...mail, from: 'Billing.Team+x@Mail.Example.test' };
    await sendMail(app, message);
    expect(app.sent).toEqual([message]);
  });

  it('accepts empty references and message IDs with punctuation', async () => {
    const app = fakeApp('test', 'msg_123');
    await expect(
      sendMail(app, {
        ...mail,
        replyTo: 'reply+thread@example.test',
        inReplyTo: '<a.b+123@example.test>',
        references: [],
      }),
    ).resolves.toBe('msg_123');
  });

  it('sends through the email service that is on and answers its message ID', async () => {
    const app = fakeApp('test', 'msg_123');
    expect(await sendMail(app, mail)).toBe('msg_123');
    expect(app.sent).toEqual([mail]);
    expect(app.outbox).toEqual([]);
  });

  it('keeps the outbox in tests when no service is on, and answers null', async () => {
    const app = fakeApp('test', null);
    expect(await sendMail(app, mail)).toBeNull();
    expect(app.outbox).toEqual([mail]);
  });

  it('refuses in production when no service is on', async () => {
    await expect(sendMail(fakeApp('production', null), mail)).rejects.toThrow(
      'No email service is on',
    );
  });

  it('writes it to .ape/emails in development, where /dev/emails lists and shows it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'buffcore-mail-'));
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const server = Fastify();
    try {
      await server.register(devEmailRoutes);
      expect((await server.inject({ url: '/dev/emails' })).body).toContain('None yet.');

      expect(await sendMail(fakeApp('development', null), { ...mail, template: 'a<b' })).toBeNull();
      const list = (await server.inject({ url: '/dev/emails' })).body;
      expect(list).toContain('Hi</a> to reader@example.test');
      const file = /href="\/dev\/emails\/([^"]+)"/.exec(list)?.[1] ?? '';
      expect(decodeURIComponent(file)).toMatch(/-a-b\.json$/);
      expect((await server.inject({ url: `/dev/emails/${file}` })).body).toBe('<p>Hi</p>');
      expect((await server.inject({ url: '/dev/emails/..%2F.env' })).statusCode).toBe(404);
    } finally {
      await server.close();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps threading and unsubscribe fields in development files and shows unsubscribe headers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'buffcore-mail-'));
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const server = Fastify();
    try {
      await server.register(devEmailRoutes);
      const message = {
        ...mail,
        ...thread,
        listUnsubscribe: {
          url: 'https://example.test/unsubscribe?token=a%2Fb&source=mail',
          oneClick: true,
        },
      };
      await sendMail(fakeApp('development', null), message);
      const list = (await server.inject({ url: '/dev/emails' })).body;
      expect(list).toContain(
        '<pre>List-Unsubscribe: &#60;https://example.test/unsubscribe?token=a%2Fb&#38;source=mail&#62;\nList-Unsubscribe-Post: List-Unsubscribe=One-Click</pre>',
      );
      const file = /href="\/dev\/emails\/([^"]+)"/.exec(list)?.[1] ?? '';
      expect(
        JSON.parse(readFileSync(join(dir, '.ape', 'emails', decodeURIComponent(file)), 'utf8')),
      ).toEqual(message);
    } finally {
      await server.close();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
