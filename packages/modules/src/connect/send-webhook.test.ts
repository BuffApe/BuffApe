import { setEncryptionKey, uuidv7 } from '@buffcore/db';
import {
  type Ctx,
  defineExtension,
  fakeHttp,
  type HttpRequest,
  verifyWebhook,
} from '@buffcore/server';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { RETENTION_DEFAULTS } from '../privacy/config.ts';
import { onRetention } from '../privacy/index.ts';
import { privacyModule } from '../privacy/manifest.ts';
import { connectModule } from './manifest.ts';
import { sendWebhook } from './send-webhook.ts';

// DNS is checked at delivery, even when the HTTP transport is a fixture.
vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => [{ address: '8.8.8.8', family: 4 }]),
}));

const SECRET = `whsec_${Buffer.from('made-up-se3-webhook-secret').toString('base64')}`;
const URL = 'https://receiver.example/private-path?token=private-query';
const payload = { contact: 'made-up-private-message-8317' };
let replies = 0;
const http = fakeHttp({
  [`POST ${URL}`]: () => ({ status: 200 }),
  'POST https://receiver.example/retry': () => ({ status: ++replies === 1 ? 500 : 200 }),
  'POST https://receiver.example/fail': () => {
    throw new Error(`${SECRET} ${payload.contact} ${URL}`);
  },
  'POST https://receiver.example/redirect': () => ({ status: 307 }),
});
const alpha = defineExtension({
  key: 'alpha',
  description: 'A sample extension sending signed deliveries to outside apps.',
  requires: { buffcore: '>=0.8.0 <0.9.0' },
  reads: [],
  hosts: ['receiver.example'],
});

describe('signed extension webhook deliveries', () => {
  let t: TestApp;
  const ctx = (): Ctx => ({
    ...t.app.ctx({ actor: { kind: 'operator', id: uuidv7(), roles: ['owner'] } }),
    extension: 'alpha',
  });
  const send = (url = URL) =>
    sendWebhook(ctx(), { url, secret: SECRET, event: 'alpha.changed', payload });
  const sql = (query: string, args: unknown[] = []) =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(query, args);
  const row = async (id: string) => {
    const found = (await sql('select * from connect_webhook_deliveries where id = ?', [id]))[0];
    if (!found) throw new Error('Missing test delivery');
    return found;
  };
  beforeAll(async () => {
    t = await createTestApp({
      modules: [identityModule(), privacyModule(), connectModule(), alpha],
      http,
      product: {
        extensions: { alpha: { package: '@test/alpha', reads: [], hosts: ['receiver.example'] } },
      },
    });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });

  it('queues an encrypted request, logs only metadata, and sends JSON accepted by verifyWebhook', async () => {
    const made = await send();
    expect(http.calls).toHaveLength(0);
    const queued = await queuedJobs(t.app, 'connect.deliver_webhook');
    expect(queued).toHaveLength(1);
    const stored = JSON.stringify(queued);
    for (const privateText of [SECRET, payload.contact, 'private-path', 'private-query'])
      expect(stored).not.toContain(privateText);
    expect(await row(made.id)).toMatchObject({
      extension: 'alpha',
      host: 'receiver.example',
      event: 'alpha.changed',
      attempts: 0,
      last_status: null,
      last_attempt_at: null,
      delivered_at: null,
    });
    await drainJobs(t.app);
    const call = http.calls.at(-1) as HttpRequest;
    expect(call).toMatchObject({ method: 'POST', url: URL, retries: 0, redirect: 'error' });
    expect(JSON.parse(call.body as string)).toEqual({ event: 'alpha.changed', payload });
    expect(call.headers).toMatchObject({
      'webhook-id': made.id,
      'webhook-timestamp': expect.any(String),
      'webhook-signature': expect.stringMatching(/^v1,/),
    });
    expect(
      verifyWebhook('standard', { body: call.body as string, headers: call.headers ?? {} }, SECRET),
    ).toBe(true);
    expect(
      verifyWebhook('standard', { body: `${call.body} `, headers: call.headers ?? {} }, SECRET),
    ).toBe(false);
    const logged = await row(made.id);
    expect(logged).toMatchObject({
      attempts: 1,
      last_status: 200,
      delivered_at: expect.any(String),
      last_attempt_at: expect.any(String),
    });
    expect(Object.keys(logged).sort()).toEqual([
      'attempts',
      'created_at',
      'delivered_at',
      'event',
      'extension',
      'host',
      'id',
      'last_attempt_at',
      'last_status',
    ]);
    for (const privateText of [SECRET, payload.contact, 'private-path', 'private-query'])
      expect(JSON.stringify(logged)).not.toContain(privateText);
    expect(await queuedJobs(t.app)).toEqual([]);
  });

  it('logs a 500 attempt even though the job rolls back, then retries with queue backoff and the same delivery ID', async () => {
    const { id } = await send('https://receiver.example/retry');
    await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    expect(await row(id)).toMatchObject({ attempts: 1, last_status: 500, delivered_at: null });
    const [waiting] = await queuedJobs(t.app);
    expect(waiting).toMatchObject({
      state: 'waiting',
      attempts: 1,
      lastError: 'Webhook delivery failed',
    });
    expect((waiting?.runAt.getTime() ?? 0) - Date.now()).toBeGreaterThan(50_000);
    const calls = http.calls.filter((call) => call.url.endsWith('/retry'));
    expect(calls).toHaveLength(1);
    await sql('update buffcore_jobs set run_at = now() where id = ?', [waiting?.id]);
    await drainJobs(t.app);
    expect(await row(id)).toMatchObject({
      attempts: 2,
      last_status: 200,
      delivered_at: expect.any(String),
    });
    const retried = http.calls.filter((call) => call.url.endsWith('/retry'));
    expect(retried).toHaveLength(2);
    for (const call of retried) {
      expect(call.headers?.['webhook-id']).toBe(id);
      expect(
        verifyWebhook(
          'standard',
          { body: call.body as string, headers: call.headers ?? {} },
          SECRET,
        ),
      ).toBe(true);
    }
    expect(await queuedJobs(t.app)).toEqual([]);
  });

  it('refuses undeclared hosts and missing extension contexts before queueing or sending', async () => {
    const before = http.calls.length;
    const count = (await sql('select count(*)::int as n from connect_webhook_deliveries'))[0]?.n;
    for (const url of [
      'https://outside.example/',
      'https://receiver.example.attacker.example/',
      'https://receiver.example@outside.example/',
    ]) {
      await expect(send(url)).rejects.toMatchObject({ status: 403 });
    }
    for (const extension of [undefined, 'missing']) {
      await expect(
        sendWebhook(
          { ...ctx(), extension },
          { url: URL, secret: SECRET, event: 'alpha.changed', payload },
        ),
      ).rejects.toMatchObject({ status: 403 });
    }
    expect(http.calls).toHaveLength(before);
    expect((await sql('select count(*)::int as n from connect_webhook_deliveries'))[0]?.n).toBe(
      count,
    );
    expect(await queuedJobs(t.app)).toEqual([]);
  });

  it('rechecks the extension hosts at delivery time through outbound', async () => {
    const { id } = await send();
    const before = http.calls.length;
    const get = vi.spyOn(t.app.composition.extensions, 'get').mockReturnValue(undefined);
    try {
      await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    } finally {
      get.mockRestore();
    }
    expect(http.calls).toHaveLength(before);
    expect(await row(id)).toMatchObject({ attempts: 1, last_status: null });
    await sql('delete from buffcore_jobs');
  });

  it('does not put transport errors, response bodies, secrets or payloads in job or delivery logs', async () => {
    const { id } = await send('https://receiver.example/fail');
    await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    const logs = JSON.stringify({ delivery: await row(id), queue: await queuedJobs(t.app) });
    for (const privateText of [SECRET, payload.contact, 'private-path', 'private-query'])
      expect(logs).not.toContain(privateText);
    expect(await row(id)).toMatchObject({ attempts: 1, last_status: null, delivered_at: null });
    await sql('delete from buffcore_jobs');
  });

  it('does not treat a redirect as a successful delivery', async () => {
    const { id } = await send('https://receiver.example/redirect');
    await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    expect(await row(id)).toMatchObject({ last_status: 307, delivered_at: null });
    expect(http.calls.at(-1)?.redirect).toBe('error');
    await sql('delete from buffcore_jobs');
  });

  it('refuses malformed requests and URL credentials', async () => {
    const input = { url: URL, secret: SECRET, event: 'alpha.changed', payload };
    for (const bad of [
      { url: 'bad' },
      { event: '' },
      { secret: 'whsec_' },
      { url: 'ftp://receiver.example/' },
      { url: 'https://user:pass@receiver.example/' },
    ]) {
      await expect(sendWebhook(ctx(), { ...input, ...bad })).rejects.toMatchObject({
        code: 'validation_failed',
      });
    }
  });

  it('accepts 24 through 64 decoded secret bytes and refuses shorter or longer secrets before queueing', async () => {
    const input = { url: URL, event: 'alpha.changed', payload };
    const before = (await queuedJobs(t.app)).length;
    for (const length of [23, 65]) {
      const secret = `whsec_${Buffer.alloc(length, 7).toString('base64')}`;
      await expect(sendWebhook(ctx(), { ...input, secret })).rejects.toMatchObject({
        code: 'validation_failed',
        details: { secret: { minBytes: 24, maxBytes: 64 } },
      });
    }
    expect(await queuedJobs(t.app)).toHaveLength(before);
    for (const length of [24, 64]) {
      const secret = `whsec_${Buffer.alloc(length, 7).toString('base64')}`;
      await sendWebhook(ctx(), { ...input, secret });
      await drainJobs(t.app);
      const call = http.calls.at(-1) as HttpRequest;
      expect(
        verifyWebhook(
          'standard',
          { body: call.body as string, headers: call.headers ?? {} },
          secret,
        ),
      ).toBe(true);
    }
  });

  it('expires delivery rows after 30 days through connect’s existing privacy retention contribution', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const ids = [uuidv7(), uuidv7(), uuidv7()];
    try {
      for (const [index, days] of [31, 30, 29].entries()) {
        await sql(
          `insert into connect_webhook_deliveries (id, extension, host, event, created_at)
          values (?, 'alpha', 'receiver.example', 'alpha.changed', ?)`,
          [ids[index], new Date(now - days * 86_400_000)],
        );
      }
      const retain = onRetention.answers(t.app).get('connect');
      expect(retain).toBeDefined();
      await retain?.(ctx(), RETENTION_DEFAULTS);
      const rows = await sql(
        'select id from connect_webhook_deliveries where id in (?, ?, ?)',
        ids,
      );
      expect(rows.map((r) => r.id).sort()).toEqual(ids.slice(1).sort());
    } finally {
      clock.mockRestore();
    }
  });

  it('fails unreadable queued deliveries safely after the encryption key changes', async () => {
    const { id } = await send();
    const before = http.calls.length;
    setEncryptionKey(Buffer.alloc(32, 7).toString('base64'));
    try {
      await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    } finally {
      setEncryptionKey(t.app.env.APE_ENCRYPTION_KEY);
    }
    expect(http.calls).toHaveLength(before);
    expect(await row(id)).toMatchObject({ attempts: 1, last_status: null, delivered_at: null });
    expect((await queuedJobs(t.app))[0]?.lastError).toBe('Webhook delivery failed');
    await sql('delete from buffcore_jobs');
  });
});
