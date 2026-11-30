// A new password found in known leaks, by the product's mode (`signIn.leakedPasswords`): refused
// on the server, or left to the screen to tell, or not checked at all; and the route a screen reads
// the leaks by, with only a hash's first 5 characters.
import { createHash } from 'node:crypto';
import { fakeHttp } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import ops from '../ops/manifest.ts';
import { closeAuth } from './auth.ts';
import { PWNED_RANGE_URL } from './leaked-passwords.ts';
import identity from './manifest.ts';

const LEAKED = 'leaked-password-789';
const HASH = createHash('sha1').update(LEAKED).digest('hex').toUpperCase();
const [PREFIX, SUFFIX] = [HASH.slice(0, 5), HASH.slice(5)];
const OTHER = 'F'.repeat(35);
/** LEAKED's range: it, another leak, the padding at 0, and a line that is no suffix. */
const RANGE = `${SUFFIX}:42\r\n${OTHER}:3\r\n${'0'.repeat(35)}:0\r\nnot-a-suffix:9\r\n`;

describe.each(['refuse', 'warn', 'off'] as const)('leaked passwords, %s', (mode) => {
  const http = fakeHttp({ [`GET ${PWNED_RANGE_URL}${PREFIX}`]: { body: RANGE } });
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, ops],
      http,
      product: { signIn: { leakedPasswords: mode } },
    });
  });
  beforeEach(() => {
    http.calls.length = 0;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const leaks = (prefix: string, headers: Record<string, string> = {}) =>
    t.server.inject({ url: `/v1/sign-in/leaks/${prefix}`, headers });
  const ranges = () => http.calls.map((c) => c.url);

  it('says the mode in the sign-in options', async () => {
    const options = await t.server.inject({ url: '/v1/sign-in/options' });
    expect(options.json()).toMatchObject({ leakedPasswords: mode });
  });

  it('answers the suffixes found with a count, from the range of an uppercased prefix', async () => {
    const res = await leaks(PREFIX.toLowerCase());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ suffixes: mode === 'off' ? [] : [SUFFIX, OTHER] });
    // With the mode `off`, nothing goes out.
    expect(ranges()).toEqual(mode === 'off' ? [] : [`${PWNED_RANGE_URL}${PREFIX}`]);
  });

  it('refuses a prefix that is not 5 hex characters', async () => {
    for (const prefix of ['5BAA', '5BAA61', 'GGGGG', `${PREFIX}${SUFFIX}`])
      expect((await leaks(prefix)).statusCode).toBe(400);
    expect(ranges()).toEqual([]);
  });

  it('answers none when the range can’t be read, and logs it (`off` asks nothing)', async () => {
    const warn = vi.spyOn(t.app.log, 'warn');
    // The fake answers no other range.
    const res = await leaks('00000');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ suffixes: [] });
    const logged = warn.mock.calls.some((c) => c[1] === 'leaked password check unavailable');
    expect(logged).toBe(mode !== 'off');
    warn.mockRestore();
  });

  it('limits each client address to 60 reads in 10 minutes', async () => {
    const from = { 'x-forwarded-for': '203.0.113.9' };
    for (let i = 0; i < 60; i++) expect((await leaks(PREFIX, from)).statusCode).toBe(200);
    expect((await leaks(PREFIX, from)).statusCode).toBe(429);
  });

  it('refuses a leaked password on sign-up only in refuse', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/sign-up',
      payload: { name: 'Pat Example', email: `leaky-${mode}@example.test`, password: LEAKED },
      headers: { origin: 'http://localhost:4302' },
    });
    if (mode === 'refuse') expect(res.json()).toMatchObject({ code: 'password_leaked' });
    else expect(res.json()).toEqual({ ok: true, next: 'verify-email' });
    expect(ranges()).toEqual(mode === 'refuse' ? [`${PWNED_RANGE_URL}${PREFIX}`] : []);
  });
});
