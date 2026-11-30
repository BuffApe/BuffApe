import { describe, expect, it } from 'vitest';
import {
  HEADER_MAX_BYTES,
  HEADER_MAX_LINES,
  readHeaders,
  syntheticMessageId,
} from './inbound-headers.ts';

const mail = (head: string, body = 'hello') => Buffer.from(`${head}\r\n\r\n${body}`, 'latin1');

describe('the three headers BuffCore reads of an inbound mail', () => {
  it('reads Message-ID, In-Reply-To and References, whatever the case of their names', () => {
    const got = readHeaders(
      mail(
        'MESSAGE-id: <a1@x.test>\r\nin-reply-to: <b2@x.test>\r\nReferences: <c3@x.test> <b2@x.test>',
      ),
    );
    expect(got).toEqual({
      messageId: '<a1@x.test>',
      inReplyTo: '<b2@x.test>',
      references: ['<c3@x.test>', '<b2@x.test>'],
    });
  });

  it('unfolds a folded line and reads LF-only mail', () => {
    const folded = Buffer.from(
      'Message-ID:\r\n <folded@x.test>\r\nReferences: <a@x.test>\r\n\t<b@x.test>\r\n\r\nbody',
    );
    expect(readHeaders(folded)).toEqual({
      messageId: '<folded@x.test>',
      references: ['<a@x.test>', '<b@x.test>'],
    });
    expect(readHeaders(Buffer.from('Message-ID: <lf@x.test>\n\nbody'))?.messageId).toBe(
      '<lf@x.test>',
    );
  });

  it('reads only the header block: a header-looking line in the body is not one', () => {
    expect(readHeaders(mail('Subject: hi', 'Message-ID: <body@x.test>'))).toEqual({});
  });

  it('has no Message-ID when it is missing, given twice, or not one ID', () => {
    expect(readHeaders(mail('Subject: hi'))?.messageId).toBeUndefined();
    expect(
      readHeaders(mail('Message-ID: <a@x.test>\r\nMessage-ID: <b@x.test>'))?.messageId,
    ).toBeUndefined();
    expect(readHeaders(mail('Message-ID: <a@x.test> <b@x.test>'))?.messageId).toBeUndefined();
    expect(readHeaders(mail('Message-ID: a@x.test'))?.messageId).toBeUndefined();
    expect(readHeaders(mail('Message-ID: <>'))?.messageId).toBeUndefined();
  });

  it('treats a value with a NUL, a control character or a stray CR as absent, but keeps the rest', () => {
    for (const bad of ['\u0000', '\u0007', '\r', '\u007f', 'é']) {
      const got = readHeaders(
        Buffer.from(`Message-ID: <a${bad}b@x.test>\r\nIn-Reply-To: <ok@x.test>\r\n\r\nx`, 'latin1'),
      );
      expect(got, bad).toEqual({ inReplyTo: '<ok@x.test>' });
    }
  });

  it('refuses a header block over its byte cap or its line cap, and reads one just inside both', () => {
    const long = 'X-Pad: '.padEnd(HEADER_MAX_BYTES + 10, 'a');
    expect(readHeaders(mail(long))).toBeUndefined();
    const many = Array.from({ length: HEADER_MAX_LINES + 1 }, (_, i) => `X-${i}: a`).join('\r\n');
    expect(readHeaders(mail(many))).toBeUndefined();
    // a million folded lines are one header, and still over the cap
    const folded = `Subject: a${'\r\n b'.repeat(1_000_000)}`;
    expect(readHeaders(mail(folded))).toBeUndefined();
    const fits = Array.from({ length: HEADER_MAX_LINES }, (_, i) => `X-${i}: a`).join('\r\n');
    expect(
      readHeaders(
        mail(
          `Message-ID: <in@x.test>\r\n${fits}`
            .split('\r\n')
            .slice(0, HEADER_MAX_LINES)
            .join('\r\n'),
        ),
      ),
    ).toEqual({
      messageId: '<in@x.test>',
    });
  });

  it('refuses a message with no blank line that is bigger than the cap, and takes a small one', () => {
    expect(readHeaders(Buffer.alloc(HEADER_MAX_BYTES + 100, 'a'))).toBeUndefined();
    expect(readHeaders(Buffer.from('Message-ID: <only@x.test>'))?.messageId).toBe('<only@x.test>');
  });

  it('caps References at 50 IDs', () => {
    const refs = Array.from({ length: 80 }, (_, i) => `<r${i}@x.test>`).join(' ');
    expect(readHeaders(mail(`References: ${refs}`))?.references).toHaveLength(50);
  });

  it('gives a mail without an ID one made from its bytes: the same bytes the same ID', () => {
    const a = syntheticMessageId(Buffer.from('one'));
    expect(a).toMatch(/^<[0-9a-f]{64}@inbound\.invalid>$/);
    expect(syntheticMessageId(Buffer.from('one'))).toBe(a);
    expect(syntheticMessageId(Buffer.from('two'))).not.toBe(a);
  });
});
