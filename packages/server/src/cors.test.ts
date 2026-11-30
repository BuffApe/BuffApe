import { ok, route } from '@buffcore/contracts';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { App } from './app.ts';
import { defineModule, handle } from './module.ts';
import { createServer } from './server.ts';
import { createTestApp, type TestApp } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const ping = route({
  name: 'get_ping',
  method: 'GET',
  path: '/v1/ping',
  access: 'public',
  response: ok,
});
const fixture = defineModule({
  key: 'ping',
  description: 'A route for testing CORS.',
  routes: [handle(ping, async () => ({ ok: true }))],
});

let testApp: TestApp;
beforeAll(async () => {
  testApp = await createTestApp({ modules: [fixture] });
});
afterAll(async () => testApp?.close());

async function checkOrigins(
  env: Pick<App['env'], 'APE_ENV' | 'APE_APP_URL' | 'APE_ADMIN_URL'>,
  allowed: string[],
  refused: string[],
) {
  const server = await createServer({ ...testApp.app, env: { ...testApp.app.env, ...env } });
  try {
    for (const origin of allowed) {
      for (const answer of await requestFrom(server, origin)) {
        expect(answer.headers['access-control-allow-origin'], origin).toBe(origin);
        expect(answer.headers['access-control-allow-credentials'], origin).toBe('true');
      }
    }
    for (const origin of refused) {
      for (const answer of await requestFrom(server, origin)) {
        expect(answer.headers['access-control-allow-origin'], origin).toBeUndefined();
        if (env.APE_ENV === 'development')
          expect(answer.headers['access-control-allow-credentials'], origin).toBeUndefined();
      }
    }
  } finally {
    await server.close();
  }
}

async function requestFrom(server: FastifyInstance, origin: string) {
  const preflight = await server.inject({
    method: 'OPTIONS',
    url: ping.path,
    headers: { origin, 'access-control-request-method': 'GET' },
  });
  const request = await server.inject({
    method: 'GET',
    url: ping.path,
    headers: { origin, cookie: 'session=fixture' },
  });
  expect(preflight.statusCode, origin).toBe(204);
  expect(request.statusCode, origin).toBe(200);
  return [preflight, request];
}

const appOrigins = ['http://localhost:4702', 'http://127.0.0.1:4702'];
const adminOrigins = ['https://localhost:4701', 'https://127.0.0.1:4701'];

it.each(['localhost', '127.0.0.1', '[::1]'])(
  'allows both development spellings for a console and app configured with %s',
  async (host) => {
    const app = `http://${host}:4702`;
    const admin = `https://${host}:4701`;
    await checkOrigins(
      { APE_ENV: 'development', APE_APP_URL: app, APE_ADMIN_URL: admin },
      [...new Set([app, admin, ...appOrigins, ...adminOrigins])],
      [
        'http://localhost:4703',
        'http://127.0.0.1:4703',
        'http://app.example.test:4702',
        'http://localhost.example.test:4702',
        'http://127.0.0.2:4702',
        'https://localhost:4702',
        'http://127.0.0.1:4701',
        ...(host === '[::1]' ? [] : ['http://[::1]:4702', 'https://[::1]:4701']),
      ],
    );
  },
);

it('keeps an exact development origin for a non-loopback app', async () => {
  const app = 'https://app.example.test:4702';
  const admin = 'https://localhost:4701';
  await checkOrigins(
    { APE_ENV: 'development', APE_APP_URL: app, APE_ADMIN_URL: admin },
    [app, ...adminOrigins],
    ['https://localhost:4702', 'https://127.0.0.1:4702'],
  );
});

it.each(['production', 'staging', 'test'] as const)(
  'keeps only the configured origins in %s',
  async (APE_ENV) => {
    await checkOrigins(
      {
        APE_ENV,
        APE_APP_URL: 'http://localhost:4702',
        APE_ADMIN_URL: 'https://127.0.0.1:4701',
      },
      ['http://localhost:4702', 'https://127.0.0.1:4701'],
      ['http://127.0.0.1:4702', 'https://localhost:4701', 'http://localhost:4703'],
    );
  },
);
