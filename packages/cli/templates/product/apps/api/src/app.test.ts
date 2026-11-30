import { actAs, createProductTestApp, member, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from './app.ts';

describe('the API', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp(composition);
  });
  afterAll(async () => t?.close());

  it('tells the signed-in member who they are, and no one else', async () => {
    const me = await t.server.inject({ url: '/v1/me', headers: actAs(member) });
    expect(me.json().user.id).toBe(member.id);
    expect((await t.server.inject({ url: '/v1/me' })).statusCode).toBe(401);
  });

  it("reaches the product's own storage, named in .env.example", async () => {
    const health = await t.server.inject({ url: '/health' });
    expect(health.json().checks.storage).toBe('ok');
  });
});
