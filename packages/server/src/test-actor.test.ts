import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { route } from '@buffcore/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineModule, handle } from './module.ts';
import { testActor } from './test-actor.ts';
import { actAs, createTestApp, productEnv, type TestApp } from './testing.ts';

const who = route({
  name: 'get_who',
  method: 'GET',
  path: '/v1/who',
  response: z.object({ id: z.string() }),
});
const whoModule = defineModule({
  key: 'who',
  description: 'Says who is acting.',
  routes: [handle(who, async (_input, ctx) => ({ id: ctx.actor?.id ?? 'nobody' }))],
});
const member = actAs({ kind: 'member', id: 'm1' });

describe('the test actor header', () => {
  it('names the actor only when APE_ENV is test', () => {
    expect(testActor(member, { APE_ENV: 'test' })).toEqual({ kind: 'member', id: 'm1' });
    expect(testActor(member, { APE_ENV: 'development' })).toBeNull();
    expect(testActor(member, { APE_ENV: 'production' })).toBeNull();
    expect(testActor({}, { APE_ENV: 'test' })).toBeNull();
  });

  describe('through the server', () => {
    let test: TestApp;
    let dev: TestApp;
    beforeAll(async () => {
      test = await createTestApp({ modules: [whoModule] });
      dev = await createTestApp({ modules: [whoModule], env: { APE_ENV: 'development' } });
    });
    afterAll(async () => {
      await test?.close();
      await dev?.close();
    });

    it('acts in a test app, and is refused in one that is not in test', async () => {
      const asTest = await test.server.inject({ url: '/v1/who', headers: member });
      expect(asTest.json()).toEqual({ id: 'm1' });
      const asDev = await dev.server.inject({ url: '/v1/who', headers: member });
      expect(asDev.statusCode).toBe(401);
    });
  });
});

describe('productEnv', () => {
  const root = mkdtempSync(join(tmpdir(), 'product-env-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("reads the .env at the repository's root, from any folder inside it", () => {
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
    writeFileSync(join(root, '.env'), '# a comment\nREDIS_URL=redis://localhost:5779\n');
    mkdirSync(join(root, 'apps', 'api'), { recursive: true });
    expect(productEnv(join(root, 'apps', 'api'))).toEqual({ REDIS_URL: 'redis://localhost:5779' });
  });

  it('is empty when the repository has no .env, or there is no repository', () => {
    rmSync(join(root, '.env'));
    expect(productEnv(root)).toEqual({});
    rmSync(join(root, 'pnpm-workspace.yaml'));
    expect(productEnv(root)).toEqual({});
  });
});
