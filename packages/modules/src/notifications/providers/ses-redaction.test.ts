import { createHttp, redact, redactText } from '@buffcore/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ses, sesService } from './ses.ts';

/** Made-up credentials: no AWS account issued them. */
const SECRET = 'made-up-secret-0123456789/abcdefghijklmnopqrstu';
const KEY_ID = 'MADEUPKEYID0123456789';
const fields = {
  region: 'us-east-1',
  accessKeyId: KEY_ID,
  secretAccessKey: SECRET,
  from: 'hello@example.test',
};
const mail = { to: 'reader@example.test', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };

afterEach(() => vi.unstubAllGlobals());

/** Every line the outbound helper writes, through the real helper over a stubbed network. */
async function logged(answer: () => Response | Promise<Response>, account?: string) {
  const lines: unknown[][] = [];
  const log = {
    info: (...a: unknown[]) => lines.push(a),
    warn: (...a: unknown[]) => lines.push(a),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answer()),
  );
  const app = { http: createHttp(log as unknown as Parameters<typeof createHttp>[0]) };
  const outcome = await ses.send(app, account ? { ...mail, account } : mail, fields).then(
    (id) => id,
    (e: Error) => e.message,
  );
  return { text: JSON.stringify([lines, outcome]), outcome };
}

describe('SES secrets stay out of logs and errors', () => {
  it('logs only method, host, status and time for a send, and not the signature', async () => {
    const { text, outcome } = await logged(
      () => new Response(JSON.stringify({ MessageId: 'm-1' }), { status: 200 }),
    );
    expect(outcome).toBe('m-1');
    expect(text).toContain('email.us-east-1.amazonaws.com');
    for (const secret of [SECRET, KEY_ID, 'authorization', 'AWS4-HMAC', 'Signature']) {
      expect(text).not.toContain(secret);
    }
  });

  it('writes nothing of the answer when SES refuses and quotes the keys back', async () => {
    const { text, outcome } = await logged(
      () =>
        new Response(JSON.stringify({ message: `bad ${SECRET} ${KEY_ID}` }), {
          status: 403,
          headers: { 'x-amzn-errortype': 'InvalidSignatureException', 'x-amzn-requestid': 'r-1' },
        }),
    );
    expect(String(outcome)).toMatch(/^Amazon SES did not accept the access key/);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(KEY_ID);
  });

  it('keeps the keys and what SES wrote out of a refused tenant call, as an error and in the log', async () => {
    const { text, outcome } = await logged(
      () =>
        new Response(JSON.stringify({ message: `bad ${SECRET} ${KEY_ID} reader@example.test` }), {
          status: 403,
          headers: { 'x-amzn-errortype': 'AccessDeniedException', 'x-amzn-requestid': 'r-2' },
        }),
      '0193a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b',
    );
    expect(String(outcome)).toMatch(/^The sending tenant for this account could not be set up/);
    for (const secret of [SECRET, KEY_ID, 'reader@example.test', 'AWS4-HMAC']) {
      expect(text).not.toContain(secret);
    }
  });

  it('hides the secret field in a logged settings object and the key id in logged text', () => {
    expect(JSON.stringify(redact(fields))).not.toContain(SECRET);
    // a key shaped like a real one (built here, so no key-shaped text sits in the repository)
    const shaped = ['AKIA', 'MADEUP0123456789'].join('');
    expect(redactText(`using ${shaped}`)).not.toContain(shaped);
    expect(sesService.fields.secretAccessKey?.secret).toBe(true);
  });
});
