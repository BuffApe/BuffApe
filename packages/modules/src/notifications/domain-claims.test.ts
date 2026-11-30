import { inspect } from 'node:util';
import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import * as notifications from '@buffcore/modules/notifications';
import type { Actor } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember, User } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { setFields, turnOn } from '../ops/services-admin.ts';
import { deleteAccount, exportFiles } from '../shared/test/privacy.ts';
import { CLAIM_MS } from './domain-claims.ts';
import { DOMAIN, DOMAINS, FIELDS, sesIdentities, tenantArn } from './test/domain-identities.ts';

const {
  checkMemberDomainIdentity,
  createDomainIdentity,
  createMemberDomainIdentity,
  removeDomainIdentity,
} = notifications;
const ACCOUNT = MINIMAL.account.id;
const OTHER = '01928c6e-0000-7000-8000-000000000020';
const OTHER_MEMBER = '01928c6e-0000-7000-8000-000000000003';
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const mine: Actor = { kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] };
const theirs: Actor = { kind: 'member', id: OTHER_MEMBER, accountIds: [OTHER] };
const product = defineProduct({
  name: 'test',
  buffcore: '0.8.28',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});
const refusal = (reason: string) => ({ messageKey: `notifications.ses.identity.${reason}` });
const MIN = 60_000;
const START = Date.parse('2030-01-01T00:00:00Z');
const SUB = `sub.${DOMAIN}`;

describe('a member claim that is not verified within 72 hours', () => {
  vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

  const { http, identities, state } = sesIdentities();
  let t: TestApp;
  const ctx = (actor: Actor = mine) => t.app.ctx({ actor });
  const claim = (actor: Actor, domain = DOMAIN) => createMemberDomainIdentity(ctx(actor), domain);
  const verify = (domain: string) =>
    Object.assign(identities.get(domain) ?? {}, { verified: true });
  const at = (ms: number) => vi.setSystemTime(START + ms);
  const rows = () =>
    t.app.orm.em
      .fork()
      .execute<{ domain: string; account_id: string }[]>(
        'select domain, account_id from notification_domain_claims order by domain',
      );
  const started = async () =>
    (
      await t.app.orm.em
        .fork()
        .execute<{ created_at: Date }[]>('select created_at from notification_domain_claims')
    ).map((r) => new Date(r.created_at).getTime());
  const deletes = (domain = DOMAIN) =>
    http.calls.filter((c) => c.method === 'DELETE' && c.url.endsWith(`/identities/${domain}`));
  const audit = () =>
    t.app.orm.em
      .fork()
      .execute<Record<string, unknown>[]>(
        "select actor_id, object_id, detail from audit_log where action = 'notifications.expire_domain_identity'",
      );

  beforeAll(async () => {
    t = await createTestApp({ modules: buffcoreModules(product), product, http });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    em.create(Account, { id: OTHER, displayId: 'OTHER', kind: 'personal' });
    em.create(User, {
      id: OTHER_MEMBER,
      name: 'Other member',
      email: 'other@example.test',
      emailVerified: true,
    });
    em.create(AccountMember, { accountId: OTHER, userId: OTHER_MEMBER, role: 'writer' });
    await em.flush();
    await setFields(ctx(owner), 'ses', FIELDS);
    await turnOn(ctx(owner), 'ses');
  });

  afterAll(async () => {
    if (!t) return;
    try {
      await closeAuth(t.app);
    } finally {
      await t.close();
    }
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(0);
    identities.clear();
    http.calls.length = 0;
    state.createFailure = state.readFailure = state.removeFailure = state.crowded = undefined;
    state.echoed = '';
    state.stuck.clear();
    const em = t.app.orm.em.fork();
    await em.execute('delete from notification_domain_claims');
    await em.execute("delete from audit_log where action like 'notifications.%'");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is 72 hours, one named constant, and adds no export', () => {
    expect(CLAIM_MS).toBe(72 * 60 * MIN);
    expect(Object.keys(notifications).filter((n) => /Claim/i.test(n))).toEqual([]);
  });

  it.each([
    ['the same domain', DOMAIN, DOMAIN, 'taken'],
    ['a subdomain', DOMAIN, SUB, 'overlap'],
    ['a superdomain', SUB, DOMAIN, 'overlap'],
  ])('still blocks %s for another account at 71 hours 59 minutes', async (_n, held, asked, why) => {
    await claim(mine, held);
    at(CLAIM_MS - MIN);
    await expect(claim(theirs, asked)).rejects.toMatchObject(refusal(why));
    expect(identities.has(held)).toBe(true);
    expect(deletes(held)).toEqual([]);
    expect(await rows()).toEqual([{ domain: held, account_id: ACCOUNT }]);
  });

  it.each([
    ['the same domain', DOMAIN, DOMAIN],
    ['a subdomain', DOMAIN, SUB],
    ['a superdomain', SUB, DOMAIN],
  ])('stops blocking %s at 72 hours and is removed once', async (_n, held, asked) => {
    await claim(mine, held);
    at(CLAIM_MS);
    await expect(claim(theirs, asked)).resolves.toMatchObject({ domain: asked });
    expect(deletes(held)).toHaveLength(1);
    expect(identities.has(held)).toBe(held === asked);
    expect(identities.get(asked)?.tenant).toBe(`bc-${OTHER}`);
    expect(await rows()).toEqual([{ domain: asked, account_id: OTHER }]);
    const [row, ...rest] = await audit();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      actor_id: 'system',
      object_id: held,
      detail: { accountId: ACCOUNT, domain: held },
    });
  });

  it('never expires a verified identity, and drops only its note', async () => {
    await claim(mine);
    verify(DOMAIN);
    at(CLAIM_MS * 2);
    await expect(claim(theirs)).rejects.toMatchObject(refusal('taken'));
    expect(identities.get(DOMAIN)).toMatchObject({ tenant: `bc-${ACCOUNT}`, verified: true });
    expect(deletes()).toEqual([]);
    expect(await rows()).toEqual([]);
    await expect(checkMemberDomainIdentity(ctx(), DOMAIN)).resolves.toMatchObject({
      status: 'verified',
    });
  });

  it('keeps a claim that became verified before the owner checks it', async () => {
    await claim(mine);
    at(CLAIM_MS + MIN);
    verify(DOMAIN);
    await expect(checkMemberDomainIdentity(ctx(), DOMAIN)).resolves.toMatchObject({
      status: 'verified',
    });
    expect(await rows()).toEqual([]);
  });

  it('answers the owner of an expired claim as for an unknown domain, who may claim again for 72 hours', async () => {
    await claim(mine);
    at(CLAIM_MS + MIN);
    await expect(checkMemberDomainIdentity(ctx(), DOMAIN)).rejects.toMatchObject(
      refusal('notFound'),
    );
    expect(identities.has(DOMAIN)).toBe(false);
    await expect(claim(mine)).resolves.toMatchObject({ domain: DOMAIN });
    at(CLAIM_MS + MIN + CLAIM_MS - MIN);
    await expect(claim(theirs)).rejects.toMatchObject(refusal('taken'));
    at(CLAIM_MS * 2 + MIN);
    await expect(claim(theirs)).resolves.toMatchObject({ domain: DOMAIN });
  });

  it('does not count expired claims against the account cap of 20', async () => {
    for (let i = 0; i < 20; i++) await claim(mine, `domain${i}.test`);
    await expect(claim(mine, 'domain20.test')).rejects.toMatchObject(refusal('limit'));
    at(CLAIM_MS);
    await expect(claim(mine, 'domain20.test')).resolves.toMatchObject({ domain: 'domain20.test' });
    expect([...identities.keys()]).toEqual(['domain20.test']);
  });

  it('cleans expired claims before it judges the cap on the listing of every identity', async () => {
    await claim(mine);
    state.crowded = () => identities.has(DOMAIN);
    at(CLAIM_MS - MIN);
    await expect(claim(theirs, 'third.test')).rejects.toMatchObject(refusal('tooMany'));
    at(CLAIM_MS);
    await expect(claim(theirs, 'third.test')).resolves.toMatchObject({ domain: 'third.test' });
    expect(identities.has(DOMAIN)).toBe(false);
  });

  it('keeps a claim blocking while SES cannot remove it, and the next read retries', async () => {
    await claim(mine);
    at(CLAIM_MS);
    state.removeFailure = 'AccessDeniedException';
    state.echoed = `${FIELDS.secretAccessKey} ${tenantArn(ACCOUNT)}`;
    const refused = await claim(theirs).catch((e: unknown) => e);
    expect(refused).toMatchObject(refusal('taken'));
    await expect(checkMemberDomainIdentity(ctx(), DOMAIN)).rejects.toMatchObject(
      refusal('notFound'),
    );
    expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${ACCOUNT}`);
    expect(await rows()).toEqual([{ domain: DOMAIN, account_id: ACCOUNT }]);
    expect(await audit()).toEqual([]);
    state.removeFailure = undefined;
    await expect(claim(theirs)).resolves.toMatchObject({ domain: DOMAIN });
    expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${OTHER}`);
    const everything = inspect({ refused, audit: await audit(), rows: await rows() }, { depth: 9 });
    expect(everything).not.toContain(FIELDS.secretAccessKey);
    expect(everything).not.toContain(tenantArn(ACCOUNT));
  });

  it('ends with one holder when two accounts claim the domain after it expired', async () => {
    await claim(mine);
    at(CLAIM_MS);
    const results = await Promise.allSettled([claim(mine), claim(theirs)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected');
    expect(lost).toMatchObject({ reason: { messageKey: expect.stringMatching(/taken|overlap/) } });
    const winner = identities.get(DOMAIN)?.tenant === `bc-${ACCOUNT}` ? ACCOUNT : OTHER;
    expect(await rows()).toEqual([{ domain: DOMAIN, account_id: winner }]);
  });

  it('lets the Owner remove a claim at any time, also one SES could not remove earlier', async () => {
    await claim(mine);
    await removeDomainIdentity(ctx(owner), ACCOUNT, DOMAIN);
    expect(identities.has(DOMAIN)).toBe(false);
    expect(await rows()).toEqual([]);
    await claim(mine);
    at(CLAIM_MS * 2);
    state.removeFailure = 'AccessDeniedException';
    await expect(claim(theirs)).rejects.toMatchObject(refusal('taken'));
    state.removeFailure = undefined;
    await removeDomainIdentity(ctx(owner), ACCOUNT, DOMAIN);
    expect(identities.has(DOMAIN)).toBe(false);
    expect(await rows()).toEqual([]);
  });

  it('never expires what the Owner set up, also after a member asks for it again', async () => {
    await createDomainIdentity(ctx(owner), ACCOUNT, DOMAIN);
    expect(await rows()).toEqual([]);
    await expect(claim(mine)).resolves.toMatchObject({ domain: DOMAIN });
    expect(await rows()).toEqual([]);
    at(CLAIM_MS * 3);
    await expect(claim(theirs)).rejects.toMatchObject(refusal('taken'));
    expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${ACCOUNT}`);
    expect(deletes()).toEqual([]);
  });

  it('stops expiring a member claim once the Owner sets it up', async () => {
    await claim(mine);
    await createDomainIdentity(ctx(owner), ACCOUNT, DOMAIN);
    expect(await rows()).toEqual([]);
    at(CLAIM_MS * 2);
    await expect(claim(theirs)).rejects.toMatchObject(refusal('taken'));
  });

  it('does not move the start of a claim when its account asks again', async () => {
    await claim(mine);
    at(10 * 60 * MIN);
    await claim(mine);
    expect(await started()).toEqual([START]);
    at(CLAIM_MS);
    await expect(claim(theirs)).resolves.toMatchObject({ domain: DOMAIN });
  });

  it('treats an identity already gone at SES as removed and drops its note', async () => {
    await claim(mine);
    identities.delete(DOMAIN);
    at(CLAIM_MS);
    await expect(claim(theirs, 'third.test')).resolves.toMatchObject({ domain: 'third.test' });
    expect(await rows()).toEqual([{ domain: 'third.test', account_id: OTHER }]);
    expect(await audit()).toEqual([]);
  });

  it('writes the expiry as the system: only the account itself can see its domain', async () => {
    await claim(mine);
    at(CLAIM_MS);
    await claim(theirs, 'third.test');
    const [row, ...rest] = await audit();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      actor_id: 'system',
      object_id: DOMAIN,
      detail: { accountId: ACCOUNT, domain: DOMAIN },
    });
    const theirExport = JSON.stringify(await exportFiles(t.app, OTHER));
    expect(theirExport).not.toContain(DOMAIN);
    expect(theirExport).not.toContain('expire_domain_identity');
  });

  it('cleans a few claims at random, so claims SES refuses cannot starve the rest', async () => {
    const stuck = DOMAINS.filter((d) => ![DOMAIN, SUB, 'trigger.test'].includes(d));
    expect(stuck).toHaveLength(24);
    const old = new Date(START - 100 * 60 * MIN);
    for (const domain of stuck) {
      identities.set(domain, { tenant: `bc-${ACCOUNT}` });
      state.stuck.add(domain);
      await t.app.orm.em
        .fork()
        .execute('insert into notification_domain_claims values (?, ?, ?)', [domain, ACCOUNT, old]);
    }
    await claim(theirs);
    at(CLAIM_MS);
    let reads = 0;
    while (identities.has(DOMAIN) && reads < 20) {
      reads++;
      await claim(theirs, 'trigger.test').catch(() => undefined);
    }
    expect(identities.has(DOMAIN)).toBe(false);
    expect((await rows()).map((r) => r.domain)).not.toContain(DOMAIN);
    expect(await rows()).toHaveLength(24 + (identities.has('trigger.test') ? 1 : 0));
  });

  it('exports an account notes while it lives and deletes them with it', async () => {
    const THIRD = '01928c6e-0000-7000-8000-000000000021';
    const THIRD_MEMBER = '01928c6e-0000-7000-8000-000000000004';
    const em = t.app.orm.em.fork();
    em.create(Account, { id: THIRD, displayId: 'THIRD', kind: 'personal' });
    em.create(User, {
      id: THIRD_MEMBER,
      name: 'Third member',
      email: 'third@example.test',
      emailVerified: true,
    });
    em.create(AccountMember, { accountId: THIRD, userId: THIRD_MEMBER, role: 'writer' });
    await em.flush();
    const third: Actor = { kind: 'member', id: THIRD_MEMBER, accountIds: [THIRD] };
    await claim(third);
    await claim(mine, 'third.test');
    expect(await exportFiles(t.app, THIRD)).toMatchObject({
      'notifications/domain-claims.json': [{ domain: DOMAIN, claimedAt: expect.any(String) }],
    });
    await deleteAccount(ctx(owner), {
      accountId: THIRD,
      anonymousId: '01928c6e-0000-7000-8000-0000000000ff',
      userIds: [THIRD_MEMBER],
    });
    expect(await rows()).toEqual([{ domain: 'third.test', account_id: ACCOUNT }]);
    expect(identities.has(DOMAIN)).toBe(false);
    expect(identities.has('third.test')).toBe(true);
  });

  it('does not let a note of a removed claim expire a new claim of another account', async () => {
    await claim(mine);
    at(10 * 60 * MIN);
    identities.delete(DOMAIN);
    await claim(theirs);
    at(CLAIM_MS + 5 * 60 * MIN);
    await expect(claim(mine)).rejects.toMatchObject(refusal('taken'));
    expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${OTHER}`);
  });
});
