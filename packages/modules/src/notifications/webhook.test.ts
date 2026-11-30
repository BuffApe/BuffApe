import { defineProduct } from '@buffcore/config';
import { runSeeds, uuidv7 } from '@buffcore/db';
import type { Actor } from '@buffcore/server';
import { createTestApp, signSvix, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { Notification } from './entities.ts';
import { RESEND_WEBHOOK_PATH } from './webhook.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

/** Made-up secrets in Resend's forms: no provider issued them. */
const SECRET = `whsec_${Buffer.from('made-up-signing-secret-0123456789').toString('base64')}`;
const OTHER = `whsec_${Buffer.from('another-made-up-secret-9876543210').toString('base64')}`;
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };

describe('Resend delivery events', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const statusOf = async (messageId: string) =>
    (await t.app.orm.em.fork().findOne(Notification, { messageId }))?.status;

  /** An email row Resend has accepted, as the send job leaves it. */
  async function sentRow(messageId: string, status: 'sent' | 'delivered' = 'sent') {
    const em = t.app.orm.em.fork();
    em.create(Notification, {
      id: uuidv7(),
      kind: 'test.hello',
      channel: 'email',
      recipientKind: 'member',
      recipientId: MINIMAL.member.id,
      locale: 'en',
      status,
      messageId,
    });
    await em.flush();
  }

  const post = (
    event: object,
    { secret = SECRET, at = Date.now() }: { secret?: string; at?: number } = {},
  ) => {
    const body = JSON.stringify(event);
    return t.server.inject({
      method: 'POST',
      url: RESEND_WEBHOOK_PATH,
      headers: { 'content-type': 'application/json', ...signSvix(body, secret, { at }) },
      body,
    });
  };
  const delivered = (id: string) => ({ type: 'email.delivered', data: { email_id: id } });
  const bounced = (id: string) => ({ type: 'email.bounced', data: { email_id: id } });

  beforeAll(async () => {
    t = await createTestApp({ modules: buffcoreModules(product), product });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await setFields(ctx(), 'resend', {
      apiKey: 're_made_up_0123456789',
      from: 'hello@example.test',
      webhookSecret: SECRET,
    });
    await turnOn(ctx(), 'resend');
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await t.app.orm.em.fork().execute('delete from notifications');
  });

  it('marks a row delivered, and a bounce after it bounced', async () => {
    await sentRow('re_msg_1');
    expect((await post(delivered('re_msg_1'))).statusCode).toBe(204);
    expect(await statusOf('re_msg_1')).toBe('delivered');
    expect((await post(bounced('re_msg_1'))).statusCode).toBe(204);
    expect(await statusOf('re_msg_1')).toBe('bounced');
  });

  it('never moves a bounced row back to delivered', async () => {
    await sentRow('re_msg_2');
    await post(bounced('re_msg_2'));
    await post(delivered('re_msg_2'));
    expect(await statusOf('re_msg_2')).toBe('bounced');
  });

  it('acknowledges other events and unknown messages without changing anything', async () => {
    await sentRow('re_msg_3');
    expect((await post({ type: 'email.opened', data: { email_id: 're_msg_3' } })).statusCode).toBe(
      204,
    );
    expect((await post(delivered('re_unknown'))).statusCode).toBe(204);
    expect((await post({ type: 'email.delivered' })).statusCode).toBe(204);
    expect(await statusOf('re_msg_3')).toBe('sent');
  });

  it('refuses a bad signature and an old timestamp', async () => {
    await sentRow('re_msg_4');
    expect((await post(delivered('re_msg_4'), { secret: OTHER })).statusCode).toBe(401);
    const old = await post(delivered('re_msg_4'), { at: Date.now() - 10 * 60_000 });
    expect(old.statusCode).toBe(401);
    const unsigned = await t.server.inject({
      method: 'POST',
      url: RESEND_WEBHOOK_PATH,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(delivered('re_msg_4')),
    });
    expect(unsigned.statusCode).toBe(401);
    expect(await statusOf('re_msg_4')).toBe('sent');
  });

  it('refuses a signed body that is not JSON', async () => {
    const body = 'not json';
    const res = await t.server.inject({
      method: 'POST',
      url: RESEND_WEBHOOK_PATH,
      headers: { 'content-type': 'application/json', ...signSvix(body, SECRET) },
      body,
    });
    expect(res.statusCode).toBe(400);
  });

  it("isn't there while Resend is off", async () => {
    await sentRow('re_msg_5');
    await turnOff(ctx(), 'resend');
    expect((await post(delivered('re_msg_5'))).statusCode).toBe(404);
    expect(await statusOf('re_msg_5')).toBe('sent');
    await turnOn(ctx(), 'resend');
  });
});
