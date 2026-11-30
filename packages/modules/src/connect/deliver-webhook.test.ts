import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { defineExtension, fakeHttp } from '@buffcore/server';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { connectModule } from './manifest.ts';
import { sendWebhook } from './send-webhook.ts';
import { WebhookDelivery } from './webhook-entity.ts';

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));
const dns = vi.mocked(lookup as (host: string, options: { all: true }) => Promise<LookupAddress[]>);
const secret = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
const host = 'receiver.example';
const url = `https://${host}:9199/private-path?token=private-query`;
let status = 200;
const http = fakeHttp({
  [`POST ${url}`]: () => ({ status }),
  'POST http://localhost:9199/private-path': { status: 204 },
  'POST http://127.0.0.1:9199/private-path': { status: 200 },
});
const hosts = [host, 'localhost', '127.0.0.1'];
const extension = defineExtension({
  key: 'alpha',
  description: 'An extension testing public HTTPS webhook deliveries.',
  requires: { buffcore: '>=0.8.0 <0.9.0' },
  reads: [],
  hosts,
});

describe('webhook delivery destination policy', () => {
  let t: TestApp;
  const send = (target = url) =>
    sendWebhook(
      { ...t.app.ctx(), extension: 'alpha' },
      {
        url: target,
        secret,
        event: 'alpha.changed',
        payload: { text: 'private-payload' },
      },
    );
  const delivery = async (id: string) =>
    (
      await t.app.orm.em
        .fork()
        .execute(
          'select attempts, last_status, delivered_at from connect_webhook_deliveries where id = ?',
          [id],
        )
    )[0];
  beforeAll(async () => {
    t = await createTestApp({
      modules: [identityModule(), connectModule(), extension],
      http,
      product: { extensions: { alpha: { package: '@test/alpha', reads: [], hosts } } },
    });
  });
  beforeEach(() => {
    t.app.env.APE_ENV = 'test';
    http.calls.length = 0;
    status = 200;
    dns.mockReset().mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
  });
  afterEach(() => {
    t.app.env.APE_ENV = 'test';
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });

  it.each(['production', 'staging', 'test'] as const)(
    'permanently refuses queued development HTTP in %s with a safe reason in logs',
    async (environment) => {
      const warn = vi.spyOn(t.app.log, 'warn');
      t.app.env.APE_ENV = 'development';
      const { id } = await send('http://localhost:9199/private-path?token=private-query');
      t.app.env.APE_ENV = environment;
      await drainJobs(t.app);
      expect(http.calls).toHaveLength(0);
      expect(dns).not.toHaveBeenCalled();
      expect(await delivery(id)).toMatchObject({
        attempts: 1,
        last_status: null,
        delivered_at: null,
      });
      expect(await queuedJobs(t.app)).toEqual([]);
      expect(warn).toHaveBeenCalledWith(
        { webhook: { id, host: 'localhost', reason: 'httpsRequired' } },
        'Webhook delivery to localhost refused: HTTPS is required.',
      );
      for (const sensitive of ['private-path', 'private-query', 'private-payload', secret]) {
        expect(JSON.stringify(warn.mock.calls)).not.toContain(sensitive);
      }
      await drainJobs(t.app);
      expect(await delivery(id)).toMatchObject({ attempts: 1 });
    },
  );

  it.each(['production', 'staging', 'test'] as const)(
    'refuses HTTP before queueing in %s, explaining the protocol requirement',
    async (environment) => {
      t.app.env.APE_ENV = environment;
      const em = t.app.orm.em.fork();
      const count = () => em.count(WebhookDelivery, {});
      const before = await count();
      for (const hostname of hosts) {
        await expect(
          send(`http://${hostname}/private-path?token=private-query`),
        ).rejects.toMatchObject({
          code: 'validation_failed',
          details: { url: `Webhook delivery to ${hostname} refused: HTTPS is required.` },
        });
      }
      expect(await count()).toBe(before);
      expect(await queuedJobs(t.app)).toEqual([]);
      expect(dns).not.toHaveBeenCalled();
      expect(http.calls).toHaveLength(0);
    },
  );

  it('refuses non-local development HTTP before queueing', async () => {
    t.app.env.APE_ENV = 'development';
    await expect(send(`http://${host}/`)).rejects.toMatchObject({
      code: 'validation_failed',
      details: { url: expect.stringContaining('HTTPS is required') },
    });
    expect(await queuedJobs(t.app)).toEqual([]);
    expect(dns).not.toHaveBeenCalled();
  });

  it('checks DNS at send time and permanently refuses a host that turned private after queueing', async () => {
    const warn = vi.spyOn(t.app.log, 'warn');
    const { id } = await send();
    expect(dns).not.toHaveBeenCalled();
    dns.mockResolvedValue([{ address: [10, 1, 2, 3].join('.'), family: 4 }]);
    await drainJobs(t.app);
    expect(http.calls).toHaveLength(0);
    expect(await delivery(id)).toMatchObject({ attempts: 1, delivered_at: null });
    expect(warn).toHaveBeenCalledWith(
      { webhook: { id, host, reason: 'publicAddressRequired' } },
      expect.stringContaining('the address must be public'),
    );
    expect(await queuedJobs(t.app)).toEqual([]);
  });

  it('sends public HTTPS on a nonstandard port with every checked address', async () => {
    dns.mockResolvedValue([
      { address: '2001:4860:4860::8888', family: 6 },
      { address: '8.8.8.8', family: 4 },
    ]);
    const { id } = await send();
    await drainJobs(t.app);
    expect(http.calls).toHaveLength(1);
    expect(http.calls[0]).toMatchObject({
      url,
      address: ['2001:4860:4860::8888', '8.8.8.8'],
      redirect: 'error',
      retries: 0,
    });
    expect(await delivery(id)).toMatchObject({
      last_status: 200,
      delivered_at: expect.any(String),
    });
  });

  it('resolves again on retry and refuses a new private address without another send', async () => {
    status = 503;
    const { id } = await send();
    await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    const [job] = await queuedJobs(t.app);
    expect(job?.attempts).toBe(1);
    dns.mockResolvedValue([{ address: 'fd00:ec2::254', family: 6 }]);
    await t.app.orm.em
      .fork()
      .execute('update buffcore_jobs set run_at = now() where id = ?', [job?.id]);
    await drainJobs(t.app);
    expect(dns).toHaveBeenCalledTimes(2);
    expect(http.calls).toHaveLength(1);
    expect(await delivery(id)).toMatchObject({
      attempts: 2,
      last_status: null,
      delivered_at: null,
    });
    expect(await queuedJobs(t.app)).toEqual([]);
  });

  it('keeps DNS failures retryable and scrubs resolver errors', async () => {
    dns.mockRejectedValue(new Error(`${url} ${secret} private-payload`));
    await send();
    await expect(drainJobs(t.app)).rejects.toThrow('Webhook delivery failed');
    const [job] = await queuedJobs(t.app);
    expect(job).toMatchObject({
      state: 'waiting',
      attempts: 1,
      lastError: 'Webhook delivery failed',
    });
    expect(http.calls).toHaveLength(0);
    await t.app.orm.em.fork().execute('delete from buffcore_jobs where id = ?', [job?.id]);
  });

  it.each(['localhost', '127.0.0.1'])('allows development HTTP to %s', async (hostname) => {
    t.app.env.APE_ENV = 'development';
    dns.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    const { id } = await send(`http://${hostname}:9199/private-path`);
    await drainJobs(t.app);
    expect(http.calls[0]).toMatchObject({ address: ['127.0.0.1'] });
    expect(await delivery(id)).toMatchObject({ delivered_at: expect.any(String) });
  });
});
