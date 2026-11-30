import { fakeHttp, type OutgoingMail } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { RESEND_URL, resend } from './resend.ts';

const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
};
const fields = { from: 'sender@example.test', apiKey: 'made-up-key' };

describe('Resend threading headers', () => {
  it('sends each threading field in Resend form, with references oldest first', async () => {
    const http = fakeHttp({ [`POST ${RESEND_URL}`]: { status: 200, body: { id: 'msg_123' } } });
    const message = {
      ...mail,
      replyTo: 'replies@example.test',
      inReplyTo: '<parent@example.test>',
      references: ['<first@example.test>', '<parent@example.test>'] as const,
    };
    expect(await resend.send({ http }, message, fields)).toBe('msg_123');
    expect(http.calls[0]?.body).toEqual({
      from: fields.from,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      reply_to: message.replyTo,
      headers: { 'In-Reply-To': message.inReplyTo, References: message.references.join(' ') },
    });
  });

  it.each([
    [{}, {}],
    [{ replyTo: 'replies@example.test' }, { reply_to: 'replies@example.test' }],
    [
      { inReplyTo: '<parent@example.test>' },
      { headers: { 'In-Reply-To': '<parent@example.test>' } },
    ],
    [{ references: ['<first@example.test>'] }, { headers: { References: '<first@example.test>' } }],
    [{ references: [] }, {}],
  ])('includes only the supplied fields: %j', async (headers, expected) => {
    const http = fakeHttp({ [`POST ${RESEND_URL}`]: { status: 200, body: { id: 'msg_123' } } });
    await resend.send({ http }, { ...mail, ...headers }, fields);
    expect(http.calls[0]?.body).toEqual({
      from: fields.from,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...expected,
    });
  });
});

describe('Resend unsubscribe headers', () => {
  const url = 'https://example.test/unsubscribe?token=a%2Fb&source=mail';
  const link = { 'List-Unsubscribe': `<${url}>` };

  it.each([
    [{}, {}],
    [{ listUnsubscribe: { url } }, { headers: link }],
    [{ listUnsubscribe: { url, oneClick: false } }, { headers: link }],
    [
      { listUnsubscribe: { url, oneClick: true } },
      { headers: { ...link, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } },
    ],
  ])('sends only the requested unsubscribe headers: %j', async (message, expected) => {
    const http = fakeHttp({ [`POST ${RESEND_URL}`]: { status: 200, body: { id: 'msg_123' } } });
    await resend.send({ http }, { ...mail, ...message }, fields);
    expect(http.calls[0]?.body).toEqual({
      from: fields.from,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...expected,
    });
  });
});

describe('Resend display name', () => {
  const send = async (service: string, fromName?: string) => {
    const http = fakeHttp({ [`POST ${RESEND_URL}`]: { status: 200, body: { id: 'msg_123' } } });
    await resend.send(
      { http },
      { ...mail, ...(fromName === undefined ? {} : { fromName }) },
      {
        ...fields,
        from: service,
      },
    );
    return http.calls[0]?.body as Record<string, unknown>;
  };

  it('is the service from, untouched, without a name (both forms)', async () => {
    expect((await send('Test <sender@example.test>'))?.from).toBe('Test <sender@example.test>');
    expect((await send('sender@example.test'))?.from).toBe('sender@example.test');
  });

  it.each([
    ['Acme', '"Acme" <sender@example.test>'],
    ['Acme, "The Best" Co', '"Acme, \\"The Best\\" Co" <sender@example.test>'],
    ['Café Müller', '"Café Müller" <sender@example.test>'],
    ['Eve\r\nBcc: x@y.z', '"Eve Bcc: x@y.z" <sender@example.test>'],
    ['x" <evil@x.com>, "y', '"x\\" <evil@x.com>, \\"y" <sender@example.test>'],
  ])('shows %j as one quoted name before the service address', async (name, from) => {
    for (const service of ['Test <sender@example.test>', 'sender@example.test']) {
      const body = await send(service, name);
      expect(body.from).toBe(from);
      expect(body.from).not.toMatch(/[\r\n]/);
      expect(JSON.stringify(body)).not.toContain('"bcc"');
      expect(body).toEqual({ from, to: [mail.to], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' });
    }
  });

  it.each(['', '   ', 'x'.repeat(79)])('refuses the name %j and sends nothing', async (name) => {
    const http = fakeHttp({});
    await expect(resend.send({ http }, { ...mail, fromName: name }, fields)).rejects.toThrow(
      'fromName',
    );
    expect(http.calls).toEqual([]);
  });
});

describe('Resend per-mail from', () => {
  it('sends as the service address only, in any case, and refuses any other before a call', async () => {
    const http = fakeHttp({ [`POST ${RESEND_URL}`]: { status: 200, body: { id: 'msg_1' } } });
    await resend.send({ http }, { ...mail, from: 'SENDER@example.test' }, fields);
    expect(http.calls).toHaveLength(1);
    for (const from of ['other@example.test', 'x@sub.example.test', 'Name <sender@example.test>']) {
      await expect(resend.send({ http }, { ...mail, from }, fields)).rejects.toThrow(
        /Email from must be/,
      );
    }
    expect(http.calls).toHaveLength(1);
  });
});

describe('Resend account', () => {
  it('ignores the account of a mail: sent as any other, nothing of it on the wire', async () => {
    const account = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
    const http = fakeHttp({ [`POST ${RESEND_URL}`]: { status: 200, body: { id: 'msg_123' } } });
    await resend.send({ http }, { ...mail, account }, fields);
    expect(http.calls).toHaveLength(1);
    expect(JSON.stringify(http.calls[0])).not.toContain(account);
  });
});
