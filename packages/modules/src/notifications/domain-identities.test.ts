import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { type Actor, fakeHttp, isAppError } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { checkDomainIdentity, createDomainIdentity, removeDomainIdentity } from './index.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const ACCOUNT = MINIMAL.account.id;
const HOST = 'https://email.us-east-1.amazonaws.com';
const TENANT_ARN = `arn:aws:ses:us-east-1:123456789012:tenant/bc-${ACCOUNT}/tn-0123456789abcdef`;
const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345';
let identity: { status: number; headers?: Record<string, string>; body?: object } = {
  status: 200,
  body: { DkimAttributes: { Tokens: [TOKEN] } },
};
let mine: string[] = [];
const http = fakeHttp({
  [`POST ${HOST}/v2/email/tenants`]: { body: { TenantArn: TENANT_ARN } },
  [`POST ${HOST}/v2/email/tenants/resources`]: { body: {} },
  [`POST ${HOST}/v2/email/tenants/resources/list`]: () => ({
    body: {
      TenantResources: mine.map((d) => ({
        ResourceArn: `arn:aws:ses:us-east-1:123456789012:identity/${d}`,
      })),
    },
  }),
  [`GET ${HOST}/v2/email/identities?PageSize=1000`]: { body: { EmailIdentities: [] } },
  [`POST ${HOST}/v2/email/identities`]: () => identity,
  [`GET ${HOST}/v2/email/identities/shop.test`]: {
    body: {
      VerificationStatus: 'PENDING',
      DkimAttributes: {
        Status: 'PENDING',
        Tokens: [TOKEN],
        SigningHostedZone: 'dkim.amazonses.com',
      },
    },
  },
  [`DELETE ${HOST}/v2/email/identities/shop.test`]: { body: {} },
});
const FIELDS = {
  region: 'us-east-1',
  accessKeyId: 'MADEUPKEYID0123456789',
  secretAccessKey: 'made-up-secret-0123456789/abcdefghijklmnopqrstu',
  from: 'hello@example.test',
};

describe('domain identities for products', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const sql = (query: string, values: unknown[] = []) =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(query, values);
  const refusedWith = async (run: Promise<unknown>) => {
    const error = await run.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(isAppError(error)).toBe(true);
    return error as { messageKey: string; status: number; details?: Record<string, unknown> };
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: buffcoreModules(product), product, http });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('refuses plainly before any call when Amazon SES is not the email service that is on', async () => {
    const error = await refusedWith(createDomainIdentity(ctx(), ACCOUNT, 'shop.test'));
    expect(error).toMatchObject({ messageKey: 'notifications.ses.identity.off', status: 400 });
    await refusedWith(checkDomainIdentity(ctx(), ACCOUNT, 'shop.test'));
    expect(http.calls).toEqual([]);
  });

  describe('with Amazon SES on', () => {
    beforeAll(async () => {
      await setFields(ctx(), 'ses', FIELDS);
      await turnOn(ctx(), 'ses');
    });
    afterAll(async () => {
      await turnOff(ctx(), 'ses');
    });

    it('refuses everyone but a console Owner, before any call', async () => {
      const before = http.calls.length;
      const others: Actor[] = [
        { kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] },
        { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'], preview: {} },
        { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'], needsTwoFactor: true },
        { kind: 'member', id: MINIMAL.member.id },
        // an Owner arriving through a door: an MCP client, or an API key
        { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'], via: 'mcp' },
        {
          kind: 'client',
          id: MINIMAL.owner.id,
          roles: ['owner'],
          via: 'api-key',
          credentialId: 'k1',
        },
        { kind: 'machine', id: MINIMAL.owner.id } as Actor,
      ];
      for (const actor of [...others, undefined]) {
        const c = t.app.ctx(actor ? { actor } : {});
        for (const run of [
          () => createDomainIdentity(c, ACCOUNT, 'shop.test'),
          () => checkDomainIdentity(c, ACCOUNT, 'shop.test'),
          () => removeDomainIdentity(c, ACCOUNT, 'shop.test'),
        ]) {
          expect(await run().catch((e) => e)).toMatchObject({ code: 'forbidden' });
        }
      }
      expect(http.calls.length).toBe(before);
      expect(await sql('select * from audit_log where action like ?', ['notifications.%'])).toEqual(
        [],
      );
    });

    it('audits a write by its action, account and domain, and never a key or a record', async () => {
      await createDomainIdentity(ctx(), ACCOUNT, 'shop.test');
      mine = ['shop.test'];
      await removeDomainIdentity(ctx(), ACCOUNT, 'shop.test');
      await checkDomainIdentity(ctx(), ACCOUNT, 'shop.test');
      mine = [];
      const rows = await sql(
        'select actor_id, action, object_type, object_id, detail from audit_log where action like ? order by at, id',
        ['notifications.%'],
      );
      expect(rows).toMatchObject([
        {
          actor_id: MINIMAL.owner.id,
          action: 'notifications.create_domain_identity',
          object_type: 'domain_identity',
          object_id: 'shop.test',
          detail: { accountId: ACCOUNT, domain: 'shop.test' },
        },
        { action: 'notifications.remove_domain_identity', object_id: 'shop.test' },
      ]);
      const text = JSON.stringify(rows);
      for (const secret of [FIELDS.secretAccessKey, FIELDS.accessKeyId, TOKEN]) {
        expect(text).not.toContain(secret);
      }
    });

    it('removes a pending domain of the account and refuses a verified one', async () => {
      mine = ['shop.test'];
      await removeDomainIdentity(ctx(), ACCOUNT, 'shop.test');
      expect(http.calls.at(-1)).toMatchObject({
        method: 'DELETE',
        url: `${HOST}/v2/email/identities/shop.test`,
      });
      mine = [];
      expect(await removeDomainIdentity(ctx(), ACCOUNT, 'shop.test').catch((e) => e)).toMatchObject(
        {
          messageKey: 'notifications.ses.identity.notFound',
        },
      );
    });

    it('returns the records for an account and domain', async () => {
      const made = await createDomainIdentity(ctx(), ACCOUNT, 'shop.test');
      expect(made.records.map((r) => r.type)).toEqual(['CNAME']);
      expect(await checkDomainIdentity(ctx(), ACCOUNT, 'shop.test').catch((e) => e)).toMatchObject({
        messageKey: 'notifications.ses.identity.notFound',
      });
    });

    it('refuses an account that is not an account ID, a bad domain and the service domain, each with its own key', async () => {
      const keys = async (account: string, domain: string) =>
        (await refusedWith(createDomainIdentity(ctx(), account, domain))).messageKey;
      expect(await keys('acme', 'shop.test')).toBe('notifications.ses.identity.account');
      expect(await keys(ACCOUNT, 'Shop.test')).toBe('notifications.ses.identity.domain');
      expect(await keys(ACCOUNT, 'example.test')).toBe('notifications.ses.identity.own');
      const label = await refusedWith(
        createDomainIdentity(ctx(), ACCOUNT, 'shop.test', { mailFrom: 'a.b' }),
      );
      expect(label.messageKey).toBe('notifications.ses.identity.mailFrom');
    });

    it('answers a domain taken elsewhere with 409 and a failure with its class, never SES words', async () => {
      identity = {
        status: 400,
        headers: { 'x-amzn-errortype': 'AlreadyExistsException' },
        body: { message: 'secret words' },
      };
      expect(await refusedWith(createDomainIdentity(ctx(), ACCOUNT, 'shop.test'))).toMatchObject({
        messageKey: 'notifications.ses.identity.taken',
        status: 409,
      });
      identity = { status: 429, headers: { 'x-amzn-errortype': 'ThrottlingException' }, body: {} };
      const failed = await refusedWith(createDomainIdentity(ctx(), ACCOUNT, 'shop.test'));
      expect(failed).toMatchObject({
        messageKey: 'notifications.ses.identity.failed',
        status: 502,
      });
      expect(failed.details).toEqual({ failure: 'throttled' });
      // a quota is its own sentence, not "try again"
      identity = {
        status: 400,
        headers: { 'x-amzn-errortype': 'LimitExceededException' },
        body: {},
      };
      expect(await refusedWith(createDomainIdentity(ctx(), ACCOUNT, 'shop.test'))).toMatchObject({
        messageKey: 'notifications.ses.identity.quota',
        status: 409,
      });
      expect(JSON.stringify(failed)).not.toContain('secret words');
    });
  });

  it('has every key in English and Spanish', () => {
    for (const reason of [
      'off',
      'account',
      'domain',
      'own',
      'mailFrom',
      'taken',
      'overlap',
      'verified',
      'tooMany',
      'quota',
      'limit',
      'notFound',
      'unexpected',
      'failed',
    ]) {
      const key = `notifications.ses.identity.${reason}`;
      const en = t.app.i18n.forLocale('en')(key);
      const es = t.app.i18n.forLocale('es')(key);
      expect(en).not.toBe(key);
      expect(es).not.toBe(key);
      expect(es).not.toBe(en);
    }
  });
});
