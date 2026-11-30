import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { defineEmail } from '@buffcore/emails';
import { type Actor, defineModule, fakeHttp, type HttpRequest, sendMail } from '@buffcore/server';
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../../identity/auth.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { buffcoreModules } from '../../index.ts';
import { emailMode } from '../../ops/services.ts';
import { runTest, serviceRows, setFields, turnOn } from '../../ops/services-admin.ts';
import { notificationKinds } from '../kinds.ts';
import { notify } from '../notify.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});
/** Made-up credentials: no AWS account issued them. */
const SECRET = 'made-up-secret-0123456789/abcdefghijklmnopqrstu';
const KEY_ID = 'MADEUPKEYID0123456789';
const FIELDS = {
  region: 'us-east-1',
  accessKeyId: KEY_ID,
  secretAccessKey: SECRET,
  from: 'Test <hello@example.test>',
};
const SEND = 'POST https://email.us-east-1.amazonaws.com/v2/email/outbound-emails';
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const mia = { kind: 'member', id: MINIMAL.member.id } as const;

const hello = defineEmail<Record<string, never>>({
  key: 'test.hello',
  subject: () => 'Hello',
  Body: () => 'Hello there.',
});
const kinds = defineModule({
  key: 'testing',
  description: 'A kind to send.',
  contributes: [
    notificationKinds.add({ 'test.hello': { to: ['member'], channels: ['email'], email: hello } }),
  ],
});

let reply: { status: number; body: unknown; headers?: Record<string, string> } = {
  status: 200,
  body: { MessageId: 'ses-msg-1' },
};
const LIST = 'GET https://email.us-east-1.amazonaws.com/v2/email/identities?PageSize=1000';
const verified = {
  status: 200,
  body: {
    EmailIdentities: [
      { IdentityType: 'DOMAIN', IdentityName: 'verified.test', VerificationStatus: 'SUCCESS' },
    ],
  },
};
const HOST = 'https://email.us-east-1.amazonaws.com';
const TENANT_ARN = `arn:aws:ses:us-east-1:123456789012:tenant/bc-${MINIMAL.account.id}/tn-0123456789abcdef`;
const http = fakeHttp({
  [SEND]: () => reply,
  [LIST]: verified,
  [`POST ${HOST}/v2/email/tenants`]: { body: { TenantArn: TENANT_ARN } },
  [`POST ${HOST}/v2/email/tenants/resources`]: { body: {} },
});
const calls = () => http.calls.filter((c: HttpRequest) => c.url.includes('amazonaws.com'));

describe('Amazon SES as an email service (test)', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner, locale: 'en' });
  const rows = () =>
    t.app.orm.em
      .fork()
      .execute<{ status: string; reason: string | null; message_id: string | null }[]>(
        'select * from notifications',
      );

  beforeAll(async () => {
    t = await createTestApp({ modules: [...buffcoreModules(product), kinds], product, http });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });

  it('is listed in Admin › Services as an email service, its secret only as set or not', async () => {
    await setFields(ctx(), 'ses', FIELDS);
    const { items: list } = await serviceRows(ctx());
    const row = list.find((r) => r.key === 'ses');
    expect(row).toMatchObject({ channel: 'email', on: false });
    const byName = Object.fromEntries((row?.fields ?? []).map((f) => [f.key, f]));
    expect(byName.secretAccessKey).toMatchObject({ secret: true, value: null, set: true });
    expect(byName.region).toMatchObject({ secret: false, value: 'us-east-1' });
    expect(byName.configurationSet).toMatchObject({ optional: true, set: false });
    expect(list.map((r) => r.key)).toEqual(expect.arrayContaining(['resend', 'smtp', 'ses']));
    expect(JSON.stringify(list)).not.toContain(SECRET);
  });

  it("sends the notification through SES once it's on and keeps only the message ID", async () => {
    await turnOn(ctx(), 'ses');
    await notify(t.app.ctx(), 'test.hello', mia, {});
    await drainJobs(t.app);
    // the member's account gets its own tenant, made once, and the send names it and the account
    expect(calls().map((c: HttpRequest) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /v2/email/tenants',
      'POST /v2/email/tenants/resources',
      'POST /v2/email/outbound-emails',
    ]);
    expect(JSON.parse(String(calls().at(-1)?.body))).toMatchObject({
      TenantName: `bc-${MINIMAL.account.id}`,
      EmailTags: [{ Name: 'bc-account', Value: MINIMAL.account.id }],
    });
    expect(await rows()).toEqual([
      expect.objectContaining({ status: 'sent', reason: null, message_id: 'ses-msg-1' }),
    ]);
    expect(JSON.stringify(await rows())).not.toContain(SECRET);
    // Admin › Environment says where email goes (its schema must list 'ses')
    expect(await emailMode(ctx())).toBe('ses');
  });

  it('sends a from on a verified domain through sendMail, and refuses any other before a send', async () => {
    http.calls.length = 0;
    const mail = { to: 'a@example.test', subject: 's', html: 'h', text: 't' };
    const error = await sendMail(t.app, { ...mail, from: 'x@other.test' }).catch((e: Error) => e);
    expect((error as Error).message).toMatch(/on a domain verified at the service/);
    expect((error as Error).message).not.toContain(SECRET);
    expect(calls().map((c: HttpRequest) => c.method)).toEqual(['GET']);
    await sendMail(t.app, { ...mail, from: 'billing@verified.test' });
    const post = calls().find((c: HttpRequest) => c.method === 'POST');
    expect(JSON.parse(String(post?.body)).FromEmailAddress).toBe('billing@verified.test');
  });

  it('shows SES’s refusal as a fixed sentence in the delivery row and the test result, without secrets', async () => {
    http.calls.length = 0;
    await t.app.orm.em.fork().execute('delete from notifications');
    reply = {
      status: 400,
      body: { message: `${SECRET} ${KEY_ID} mia@example.test` },
      headers: { 'x-amzn-errortype': 'SendingPausedException', 'x-amzn-requestid': 'req-1' },
    };
    await notify(t.app.ctx(), 'test.hello', mia, {});
    await drainJobs(t.app).catch(() => undefined);
    const [row] = await rows();
    expect(row?.reason).toBe(
      "Amazon SES has paused this account's sending (status 400, request req-1)",
    );
    const tested = await runTest(ctx(), 'ses');
    expect(tested.lastTest?.ok).toBe(false);
    expect(JSON.stringify([row, tested])).not.toContain(SECRET);
    expect(JSON.stringify([row, tested.lastTest])).not.toContain(KEY_ID);
    reply = { status: 200, body: { MessageId: 'ses-msg-2' } };
  });
});
