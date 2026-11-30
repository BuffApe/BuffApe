import { signSvix } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpsService } from './entities.ts';
import { runTest, setFields, turnOn } from './services-admin.ts';
import { REF, SENTINEL, vaultApp } from './test/vault.ts';

describe('safe and honest service failures', () => {
  let v: Awaited<ReturnType<typeof vaultApp>>;
  beforeAll(async () => {
    v = await vaultApp();
  });
  afterAll(async () => {
    await v?.t.close();
  });
  afterEach(() => vi.useRealTimers());
  beforeEach(async () => {
    v.resolver.mockReset().mockResolvedValue(SENTINEL);
    v.reply(200, { id: 'sent' });
    await setFields(v.ctx(), 'resend', {
      apiKey: REF,
      webhookSecret: '',
      from: 'hello@example.test',
    });
    await turnOn(v.ctx(), 'resend');
  });

  it('records a real refusal after an earlier successful test instead of keeping test OK', async () => {
    expect((await runTest(v.ctx(), 'resend')).lastTest?.ok).toBe(true);
    v.resolver.mockResolvedValue(null);
    const count = v.http.calls.length;
    const result = await v.admin('POST', '/resend/test');
    expect(result.statusCode).toBe(200);
    expect(result.json().lastTest).toMatchObject({
      ok: false,
      reason: 'The secret for resend.apiKey is unavailable.',
    });
    const row = await v.t.app.orm.em.fork().findOneOrFail(OpsService, { key: 'resend' });
    expect(row.testOk).toBe(false);
    expect(row.testReason).toBe('The secret for resend.apiKey is unavailable.');
    expect(v.http.calls).toHaveLength(count);
  });
  it('records a resolver timeout without calling the provider or accepting a late value', async () => {
    expect((await runTest(v.ctx(), 'resend')).lastTest?.ok).toBe(true);
    let entered!: () => void;
    let finish!: (value: string) => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    v.resolver.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
          entered();
        }),
    );
    const count = v.http.calls.length;
    vi.useFakeTimers();
    const action = v.admin('POST', '/resend/test').then((response) => response);
    await started;
    await vi.advanceTimersByTimeAsync(5_000);
    const result = await action;
    expect(result.statusCode).toBe(200);
    expect(result.json().lastTest).toMatchObject({
      ok: false,
      reason: 'The secret for resend.apiKey timed out.',
    });
    finish(SENTINEL);
    await vi.advanceTimersByTimeAsync(1);
    expect(v.http.calls).toHaveLength(count);
  });
  it('withholds a provider reason in mixed literal and reference settings without blaming availability', async () => {
    await setFields(v.ctx(), 'resend', {
      apiKey: 'literal-api-key',
      webhookSecret: { ref: 'mail/webhook' },
    });
    v.reply(422, { message: `Unverified domain ${SENTINEL}` });
    const result = await runTest(v.ctx(), 'resend');
    expect(result.lastTest).toMatchObject({
      ok: false,
      reason:
        'resend failed; its reason is withheld because resend.webhookSecret is held by the host.',
    });
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
  });
  it('does not resolve a webhook secret for missing, malformed or stale Svix headers', async () => {
    await setFields(v.ctx(), 'resend', { webhookSecret: { ref: 'mail/webhook' } });
    v.resolver.mockClear().mockResolvedValue(null);
    const body = JSON.stringify({ type: 'ignored' });
    const good = signSvix(body, 'whsec_bWFkZS11cA==');
    const headers = [
      {},
      { ...good, 'svix-id': '' },
      { ...good, 'svix-timestamp': 'bad' },
      { ...good, 'svix-timestamp': String(Math.floor(Date.now() / 1_000) - 601) },
      { ...good, 'svix-signature': 'not-a-signature' },
    ];
    for (const signed of headers) {
      const response = await v.t.server.inject({
        method: 'POST',
        url: '/v1/webhooks/resend',
        body,
        headers: { 'content-type': 'application/json', ...signed },
      });
      expect(response.statusCode).toBe(401);
      expect(response.body).not.toContain('webhookSecret');
    }
    expect(v.resolver).not.toHaveBeenCalled();
  });
  it('uses a generic webhook failure when a correctly shaped request meets an unavailable secret', async () => {
    await setFields(v.ctx(), 'resend', { webhookSecret: { ref: 'mail/webhook' } });
    v.resolver.mockClear().mockResolvedValue(null);
    const body = JSON.stringify({ type: 'ignored' });
    const response = await v.t.server.inject({
      method: 'POST',
      url: '/v1/webhooks/resend',
      body,
      headers: { 'content-type': 'application/json', ...signSvix(body, 'whsec_bWFkZS11cA==') },
    });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('webhookSecret');
    expect(response.body).not.toContain('resend');
    expect(v.resolver).toHaveBeenCalledTimes(1);
  });
});
