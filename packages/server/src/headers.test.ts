import { ok, route } from '@buffcore/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refuseTestEnv } from './compose.ts';
import { securityHeaders } from './headers.ts';
import { defineModule, handle } from './module.ts';
import { createTestApp, type TestApp } from './testing.ts';

const hello = route({
  name: 'get_hello',
  method: 'GET',
  path: '/v1/hello',
  access: 'public',
  response: ok,
});
const crash = route({
  name: 'get_crash',
  method: 'GET',
  path: '/v1/crash',
  access: 'public',
  response: ok,
});
const greeter = defineModule({
  key: 'greeter',
  description: 'Answers, and fails.',
  routes: [
    handle(hello, async () => ({ ok: true })),
    handle(crash, async () => {
      throw new Error('boom');
    }),
  ],
});

const EVERY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
};

describe('security headers', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [greeter] });
  });
  afterAll(async () => t?.close());

  it('are on every API response: an answer, a refusal, an error, a missing route and health', async () => {
    const answers = await Promise.all(
      ['/v1/hello', '/v1/crash', '/v1/nope', '/health', '/v1/openapi.json'].map((url) =>
        t.server.inject({ url }),
      ),
    );
    expect(answers.map((r) => r.statusCode)).toEqual([200, 500, 404, 200, 200]);
    for (const answer of answers) {
      expect(answer.headers).toMatchObject(EVERY);
      // Development and tests: no HSTS, which a browser would keep for a year.
      expect(answer.headers['strict-transport-security']).toBeUndefined();
    }
  });

  it('add HTTPS only (HSTS) in production', () => {
    expect(securityHeaders({ APE_ENV: 'production' })).toEqual({
      ...EVERY,
      'strict-transport-security': 'max-age=31536000',
    });
    expect(securityHeaders({ APE_ENV: 'development' })).toEqual(EVERY);
  });
});

describe('a server', () => {
  it('never starts with APE_ENV=test, which reads the test actor header', () => {
    expect(() => refuseTestEnv({ APE_ENV: 'test' })).toThrow(/a server never runs with it/);
    expect(() => refuseTestEnv({ APE_ENV: 'production' })).not.toThrow();
    expect(() => refuseTestEnv({ APE_ENV: 'development' })).not.toThrow();
  });
});
