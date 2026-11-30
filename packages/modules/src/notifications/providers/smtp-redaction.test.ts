import type { App, OutgoingMail } from '@buffcore/server';
import { createTransport } from 'nodemailer';
import { afterEach, expect, it, vi } from 'vitest';
import { smtp } from './smtp.ts';

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));
afterEach(() => vi.clearAllMocks());

const mail: OutgoingMail = {
  to: 'reader@example.test',
  subject: 'Hi',
  text: 'Hi',
  html: '<p>Hi</p>',
};
const app = {} as Pick<App, 'http'>;

// Independent oracle: inspect each character's coverage in the original text.
function expected(text: string, password: string): string {
  const hidden = Array<boolean>(text.length).fill(false);
  for (let at = 0; at < text.length; at++)
    if (password && text.startsWith(password, at)) hidden.fill(true, at, at + password.length);
  return Array.from({ length: text.length }, (_, at) =>
    hidden[at] ? (hidden[at - 1] ? '' : '[secret]') : text[at],
  ).join('');
}

const cases = [
  { name: 'self-overlap', password: 'aa', message: '<aaa>' },
  { name: 'longer self-overlap', password: 'abab', message: '<ababab>' },
  { name: 'contained occurrence', password: 'abc', message: '<xabcx>' },
  { name: 'a password twice', password: 'abc', message: '<abc/abc>' },
  { name: 'touching spans', password: 'abc', message: '<abcabc>' },
  { name: 'no match', password: 'abc', message: '<unchanged>' },
  { name: 'empty password', password: '', message: '<unchanged>' },
  { name: 'absent password', password: undefined, message: '<unchanged>' },
  { name: 'whitespace stays a password', password: ' ', message: '<a b>' },
  { name: 'scrubs whitespace before normalizing', password: '  ', message: '<a   b>' },
  { name: 'literal metacharacters', password: '[x]', message: '<[x][x]>' },
  { name: 'Unicode overlap', password: '🐒é🐒', message: '<🐒é🐒é🐒>' },
  {
    name: 'redacts before the 300-character cut',
    password: 'abcdef',
    message: `${'!'.repeat(265)}abcdef`,
  },
];

it.each(cases)('$name: hides every password character', async ({ password, message }) => {
  for (const failure of [new Error(message), message]) {
    const sendMail = vi.fn().mockRejectedValue(failure);
    const close = vi.fn();
    vi.mocked(createTransport).mockReturnValue({ sendMail, close } as unknown as ReturnType<
      typeof createTransport
    >);
    const fields = { user: 'visible-user', ...(password === undefined ? {} : { password }) };
    const error = await smtp.send(app, mail, fields).catch((error: Error) => error);
    const safe = expected(message, password ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const said = `SMTP didn't send the email (${safe})`;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(expected(said, password ?? '').slice(0, 300));
    expect(close).toHaveBeenCalledOnce();
  }
});

it.each([
  { name: 'trailing space', password: 'a ', message: 'a ', clean: '[secret]' },
  { name: 'leading space', password: ' a', message: ' a', clean: '[secret]' },
  { name: 'inner spaces', password: 'a  b', message: 'a  b', clean: '[secret]' },
  { name: 'newline', password: 'a\nb', message: 'a\nb', clean: '[secret]' },
  { name: 'tabs', password: '\ta\t', message: '\ta\t', clean: '[secret]' },
  { name: 'whitespace only', password: '  ', message: '   ', clean: '[secret]' },
  { name: 'self-overlap with spaces', password: 'a a', message: 'a a a', clean: '[secret]' },
  { name: 'normalized match', password: 'a b', message: 'a\t \r\nb', clean: '[secret]' },
  {
    name: 'raw and normalized matches',
    password: 'a b',
    message: 'raw a b then a\tb',
    clean: 'raw [secret] then [secret]',
  },
  { name: 'no match', password: 'abc', message: ' \t harmless \t ', clean: 'harmless' },
])(
  '$name: scrubs before and after normalization through smtp.send',
  async ({ password, message, clean }) => {
    for (const failure of [new Error(message), message]) {
      const close = vi.fn();
      vi.mocked(createTransport).mockReturnValue({
        sendMail: vi.fn().mockRejectedValue(failure),
        close,
      } as unknown as ReturnType<typeof createTransport>);
      const error = await smtp.send(app, mail, { password }).catch((error: Error) => error);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(`SMTP didn't send the email (${clean})`);
      expect(close).toHaveBeenCalledOnce();
    }
  },
);

it('still scrubs addresses, provider keys and bearer tokens after the password', async () => {
  vi.mocked(createTransport).mockReturnValue({
    sendMail: vi
      .fn()
      .mockRejectedValue(
        new Error('aaa reader@example.test sk_0123456789abcdef Bearer made.up-token'),
      ),
    close: vi.fn(),
  } as unknown as ReturnType<typeof createTransport>);
  await expect(smtp.send(app, mail, { password: 'aa' })).rejects.toThrow(
    "SMTP didn't send the email ([secret] [email] [key] Bearer [token])",
  );
});

it('uses only the password, leaving an echoed user field visible', async () => {
  vi.mocked(createTransport).mockReturnValue({
    sendMail: vi.fn().mockRejectedValue(new Error('visible-user')),
    close: vi.fn(),
  } as unknown as ReturnType<typeof createTransport>);
  await expect(smtp.send(app, mail, { user: 'visible-user', password: 'abc' })).rejects.toThrow(
    "SMTP didn't send the email (visible-user)",
  );
});
