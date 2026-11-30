import type { OutgoingMail } from '@buffcore/server';
import { createTransport } from 'nodemailer';
import { expect, it } from 'vitest';
import { smtpMessage } from './smtp.ts';

const from = 'sender@example.test';
const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: 'Hi',
};
const url = 'https://example.test/unsubscribe?token=a%2Fb&source=mail';
const link = `List-Unsubscribe: <${url}>`;

it.each([
  [{}, []],
  [{ listUnsubscribe: { url } }, [link]],
  [{ listUnsubscribe: { url, oneClick: false } }, [link]],
  [
    { listUnsubscribe: { url, oneClick: true } },
    [link, 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'],
  ],
])('writes only the requested unsubscribe headers: %j', async (message, expected) => {
  const options = smtpMessage({ ...mail, ...message }, { from });
  if (!expected.length) expect(options).toEqual({ from, ...mail });
  const info = await createTransport({ streamTransport: true, buffer: true }).sendMail(options);
  const source = (info.message as Buffer).toString('utf8');
  const head = source.slice(0, source.indexOf('\r\n\r\n')).replace(/\r\n[ \t]+/g, ' ');
  expect(head.split('\r\n').filter((line) => /^List-Unsubscribe/i.test(line))).toEqual(expected);
});
