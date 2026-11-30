import type { OutgoingMail } from '@buffcore/server';
import { createTransport } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { smtpMessage } from './smtp.ts';

const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
};

/** The message source Nodemailer would put on the wire, and its envelope. */
async function wire(fromName: string | undefined, from: string) {
  const message = smtpMessage(
    { ...mail, ...(fromName === undefined ? {} : { fromName }) },
    { from },
  );
  const info = await createTransport({ streamTransport: true, buffer: true }).sendMail(message);
  const source = (info.message as Buffer).toString('utf8');
  const head = source.slice(0, source.indexOf('\r\n\r\n'));
  // unfold continuation lines: one header is one logical line
  const headers = head.replace(/\r\n[ \t]+/g, ' ').split('\r\n');
  return { headers, from: headers.filter((h) => /^From:/i.test(h)), envelope: info.envelope };
}

const SERVICE = ['Test <sender@example.test>', 'sender@example.test'];

describe('SMTP display name', () => {
  it('hands Nodemailer the service from, unchanged, without a name', () => {
    expect(smtpMessage(mail, { from: 'Test <sender@example.test>' }).from).toBe(
      'Test <sender@example.test>',
    );
  });

  it('writes the service from as before without a name (both forms)', async () => {
    expect((await wire(undefined, SERVICE[0] ?? '')).from).toEqual([
      'From: Test <sender@example.test>',
    ]);
    expect((await wire(undefined, SERVICE[1] ?? '')).from).toEqual(['From: sender@example.test']);
  });

  it.each([
    ['Acme', 'From: Acme <sender@example.test>'],
    ['Acme, "The Best" Co', 'From: "Acme, \\"The Best\\" Co" <sender@example.test>'],
    // Nodemailer encodes the non-ASCII name as an encoded-word (RFC 2047)
    ['Café Müller', /^From: =\?UTF-8\?[QB]\?.+\?= <sender@example\.test>$/],
  ])('writes %j as one From line with the service address', async (name, line) => {
    for (const from of SERVICE) {
      const out = await wire(name, from);
      expect(out.from).toHaveLength(1);
      if (typeof line === 'string') expect(out.from[0]).toBe(line);
      else expect(out.from[0]).toMatch(line);
      expect(out.envelope.from).toBe('sender@example.test');
    }
  });

  it('cannot add a header from a name with CR and LF', async () => {
    const out = await wire('Eve\r\nBcc: x@y.z', SERVICE[0] ?? '');
    expect(out.headers.some((h) => /^Bcc:/i.test(h))).toBe(false);
    expect(out.from).toEqual(['From: "Eve Bcc: x@y.z" <sender@example.test>']);
    expect(out.envelope.to).toEqual([mail.to]);
  });

  it('cannot close the quote and add an address', async () => {
    const out = await wire('x" <evil@x.com>, "y', SERVICE[0] ?? '');
    expect(out.from).toHaveLength(1);
    expect(out.from[0]).toMatch(/<sender@example\.test>$/);
    expect(out.envelope.from).toBe('sender@example.test');
    expect(out.envelope.to).toEqual([mail.to]);
    // the header holds exactly one address: the service's
    expect(out.from[0]?.match(/<[^<>]*>/g)?.at(-1)).toBe('<sender@example.test>');
  });

  it.each(['', '   ', 'x'.repeat(79)])('refuses the name %j', (name) => {
    expect(() => smtpMessage({ ...mail, fromName: name }, { from: SERVICE[0] ?? '' })).toThrow(
      'fromName',
    );
  });
});

describe('SMTP per-mail from', () => {
  it('is the service address only, in any case; any other is refused', () => {
    const service = { from: 'Test <sender@example.test>' };
    expect(smtpMessage({ ...mail, from: 'SENDER@example.test' }, service).from).toBe(service.from);
    for (const from of ['other@example.test', 'x@sub.example.test', 'Name <sender@example.test>']) {
      expect(() => smtpMessage({ ...mail, from }, service)).toThrow(/Email from must be/);
    }
  });
});

describe('SMTP account', () => {
  it('ignores the account of a mail: the message is the same, nothing of it on the wire', async () => {
    const account = '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
    const plain = smtpMessage(mail, { from: 'sender@example.test' });
    const withAccount = smtpMessage({ ...mail, account }, { from: 'sender@example.test' });
    expect(withAccount).toEqual(plain);
    expect(JSON.stringify(withAccount)).not.toContain(account);
  });
});
