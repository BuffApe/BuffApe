import { member } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approvePayout, exportPayouts, getStatement } from './contract.ts';
import { Link } from './entity.ts';
import { WINDOW } from './links.ts';
import { affiliatesSettings } from './settings.ts';
import { create, MINIMAL, owner, post, setup } from './test/app.ts';

describe('AFF1 review regressions', () => {
  let t: Awaited<ReturnType<typeof create>>;
  let id: string;
  let code: string;
  beforeAll(async () => {
    t = await create();
    ({ id, code } = await setup(t));
  });
  afterAll(() => t?.close());

  it('limits a public click burst to 30 per minute per address', async () => {
    const click = (address: string) =>
      t.server.inject({
        url: `/v1/ext/affiliates/links/${code}`,
        headers: { 'x-forwarded-for': address },
      });
    for (let index = 0; index < 30; index++)
      expect((await click('192.0.2.83')).statusCode).toBe(302);
    const limited = await click('192.0.2.83');
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await t.app.orm.em.fork().findOneOrFail(Link, { code })).clicks).toBe(30);
    const another = await click('192.0.2.84');
    expect(another.statusCode).toBe(302);
    expect(another.headers['set-cookie']).toContain(`Max-Age=${WINDOW / 1000}`);
  });

  it('refuses members and support operators at all five human action routes', async () => {
    const calls = [
      ['/affiliates', { email: 'refused@example.test' }],
      [`/affiliates/${id}/close`, undefined],
      [`/affiliates/${id}/links`, { placement: 'email' }],
      ['/terms/publish', undefined],
      [`/affiliates/${id}/clients`, { accountId: MINIMAL.account.id }],
    ] as const;
    for (const actor of [member, { ...owner, roles: ['support'] }]) {
      for (const [path, body] of calls)
        expect((await post(t, path, body, actor)).statusCode).toBe(403);
    }
  });
});

it('marks money-only reads accurately and leaves payout approval with normal action auditing', () => {
  for (const contract of [getStatement, exportPayouts, approvePayout]) {
    expect(contract).not.toHaveProperty('carries');
  }
  expect(getStatement.audit).toBe('sensitive-read');
  expect(exportPayouts.audit).toBe('sensitive-read');
  expect(approvePayout).not.toHaveProperty('audit');
  expect(approvePayout.action).toEqual({ risk: 'high', alwaysHuman: true });
});

it('has one fixed click window, with no unused window setting', () => {
  expect(affiliatesSettings.parse({})).not.toHaveProperty('clickWindowDays');
  expect(WINDOW).toBe(90 * 86_400_000);
});
