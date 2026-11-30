import { createHmac } from 'node:crypto';
import { defineModule } from '@buffcore/server';

/**
 * Test helpers for the identity tests: an authenticator app's code, a cookie jar, an email
 * service a test can hold or stop, and an answer as a caller sees it.
 */

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as an authenticator app computes it. */
export function totp(otpauthUri: string, now = Date.now()): string {
  const secret = new URL(otpauthUri).searchParams.get('secret') ?? '';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)?.map((b) => Number.parseInt(b, 2)) ?? []);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const offset = (h.at(-1) as number) & 0xf;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A tiny cookie jar for `inject`. */
export function jar() {
  const cookies = new Map<string, string>();
  return {
    take(setCookie: string | string[] | undefined) {
      for (const c of [setCookie ?? []].flat()) {
        const [pair = ''] = c.split(';');
        const [name = '', value = ''] = pair.split('=');
        if (value) cookies.set(name.trim(), value);
        else cookies.delete(name.trim());
      }
    },
    header: () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    /** The session token inside the signed session cookie. */
    sessionToken: () => {
      const value = [...cookies].find(([k]) => k.endsWith('session_token'))?.[1] ?? '';
      return decodeURIComponent(value).split('.')[0] ?? '';
    },
  };
}

export type Jar = ReturnType<typeof jar>;

/**
 * An email service that holds every email until the test lets it go, or fails, as the test says
 * (and otherwise leaves the email in the outbox), and error tracking that remembers.
 */
export const mailService = {
  hold: null as Promise<void> | null,
  release: () => {},
  down: false,
  errors: [] as unknown[],
};
/** Hold every email from now until `mailService.release()`: an answer that waits for one hangs. */
export function holdMail() {
  mailService.hold = new Promise<void>((resolve) => {
    mailService.release = () => {
      mailService.hold = null;
      resolve();
    };
  });
}
export const testMail = defineModule({
  key: 'test_mail',
  description: 'Test helper: an email service that holds its emails as the test says, or fails.',
  hooks: {
    'server.sendMail': async () => {
      if (mailService.hold) await mailService.hold;
      if (mailService.down) throw new Error('The email service is down');
      return null;
    },
    'server.onError': async (error) => void mailService.errors.push(error),
  },
});

/** What a caller sees of an answer: all of it but the time, the request's ID and its count. */
export function answerOf(res: {
  statusCode: number;
  headers: Record<string, unknown>;
  payload: string;
}) {
  const ownHeaders = ['date', 'x-request-id', 'x-ratelimit-remaining', 'x-ratelimit-reset'];
  const headers = Object.entries(res.headers).filter(([k]) => !ownHeaders.includes(k));
  return { status: res.statusCode, headers, body: res.payload };
}
