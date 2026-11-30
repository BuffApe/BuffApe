import { sendMail } from '@buffcore/server';
import { actAs, signSvix } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { notify } from '../notifications/notify.ts';
import { OpsService } from './entities.ts';
import { secretsOf } from './service-secrets.ts';
import { serviceConfig } from './services.ts';
import { MINIMAL, mail, REF, rawDatabase, SENTINEL, vaultApp } from './test/vault.ts';

describe('host secret references in Services and email', () => {
  let v: Awaited<ReturnType<typeof vaultApp>>;
  beforeAll(async () => {
    v = await vaultApp();
  });
  afterAll(async () => {
    await v?.t.close();
  });
  const stored = () => v.t.app.orm.em.fork().findOneOrFail(OpsService, { key: 'resend' });
  const save = (apiKey: string | typeof REF = REF) =>
    v.admin('PATCH', '/resend', { apiKey, from: 'hello@example.test' });

  it('refuses a reference without a resolver before writing, even while off; literals still work', async () => {
    delete v.t.app.resolveSecret;
    const before = await v.t.app.orm.em.fork().find(OpsService, {});
    expect((await save()).statusCode).toBe(503);
    expect(await v.t.app.orm.em.fork().find(OpsService, {})).toEqual(before);
    expect((await save('literal')).statusCode).toBe(200);
    expect((await v.admin('POST', '/resend/test')).json().lastTest.ok).toBe(true);
    expect((await v.admin('POST', '/resend/on')).statusCode).toBe(200);
    expect(await sendMail(v.t.app, mail)).toBe('sent');
    v.t.app.resolveSecret = v.resolver;
  });
  it('stores only the reference, replaces the literal, and never resolves at save or list', async () => {
    v.resolver.mockClear();
    const saved = await save();
    expect(saved.statusCode).toBe(200);
    expect(saved.json().fields.find((f: { key: string }) => f.key === 'apiKey')).toMatchObject({
      external: true,
      set: true,
      value: null,
    });
    expect(secretsOf(await stored())).toEqual({ apiKey: REF });
    const listed = await v.admin('GET', '');
    expect(listed.body).not.toContain(REF.ref);
    expect(saved.body).not.toContain('literal');
    expect(v.resolver).not.toHaveBeenCalled();
    const audit = await v.t.app.orm.em.fork().execute('select * from audit_log');
    expect(JSON.stringify(audit)).not.toContain(REF.ref);
  });
  it('rejects references on plain fields, malformed objects and non-Owners', async () => {
    for (const fields of [
      { from: REF },
      { apiKey: { ref: '' } },
      { apiKey: { ref: 'x', extra: true } },
    ]) {
      expect((await v.admin('PATCH', '/resend', fields)).statusCode).toBe(400);
    }
    expect(
      (
        await v.admin(
          'PATCH',
          '/resend',
          { apiKey: REF },
          actAs({ kind: 'member', id: MINIMAL.member.id }),
        )
      ).statusCode,
    ).toBe(403);
    expect(secretsOf(await stored())).toEqual({ apiKey: REF });
  });
  it('resolves separate sends within the settings cache and follows rotation without a write', async () => {
    v.resolver.mockClear().mockResolvedValueOnce('valueA').mockResolvedValueOnce('valueB');
    const before = (await stored()).changedAt;
    await sendMail(v.t.app, mail);
    await sendMail(v.t.app, mail);
    expect(v.resolver).toHaveBeenCalledTimes(2);
    expect(v.resolver.mock.calls.map((args) => args[1])).toEqual([
      { purpose: 'resend.apiKey', signal: expect.any(AbortSignal) },
      { purpose: 'resend.apiKey', signal: expect.any(AbortSignal) },
    ]);
    expect(v.http.calls.slice(-2).map((c) => c.headers?.authorization)).toEqual([
      'Bearer valueA',
      'Bearer valueB',
    ]);
    expect((await stored()).changedAt).toEqual(before);
  });
  it.each(['null', 'throw', 'reject', 'empty', 'malformed'])(
    'a %s after a good send refuses without a provider call or outbox fallback',
    async (kind) => {
      v.resolver.mockResolvedValue(SENTINEL);
      await sendMail(v.t.app, mail);
      v.resolver.mockImplementation(() => {
        if (kind === 'throw') throw new Error(SENTINEL);
        if (kind === 'reject') return Promise.reject(new Error(SENTINEL));
        return Promise.resolve(
          kind === 'null' ? null : kind === 'empty' ? '' : (17 as unknown as string),
        );
      });
      const count = v.http.calls.length;
      await expect(sendMail(v.t.app, mail)).rejects.toMatchObject({
        code: 'service_secret_unavailable',
      });
      expect(v.http.calls).toHaveLength(count);
      expect(v.t.app.outbox).toEqual([]);
    },
  );
  it('discards a late answer so a timed-out send never calls the provider', async () => {
    let finish!: (value: string) => void;
    v.resolver.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const count = v.http.calls.length;
    vi.useFakeTimers();
    try {
      const action = sendMail(v.t.app, mail);
      const failed = expect(action).rejects.toMatchObject({ code: 'service_secret_timed_out' });
      await vi.advanceTimersByTimeAsync(5_000);
      await failed;
      finish(SENTINEL);
      await vi.advanceTimersByTimeAsync(1);
      expect(v.http.calls).toHaveLength(count);
      expect(v.t.app.outbox).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('fails a restored reference with no resolver at use instead of treating the service as off', async () => {
    delete v.t.app.resolveSecret;
    await expect(sendMail(v.t.app, mail)).rejects.toMatchObject({
      code: 'service_secret_unavailable',
    });
    v.t.app.resolveSecret = v.resolver;
  });
  it('resolves service tests once and replaces provider errors that echo arbitrary values', async () => {
    v.resolver.mockClear().mockResolvedValue(SENTINEL);
    v.reply(401, { message: `echo ${SENTINEL}` });
    const response = await v.admin('POST', '/resend/test');
    expect(response.statusCode).toBe(200);
    expect(response.json().lastTest).toMatchObject({
      ok: false,
      reason: 'resend failed; its reason is withheld because resend.apiKey is held by the host.',
    });
    expect(v.resolver).toHaveBeenCalledTimes(1);
    expect(response.body).not.toContain(SENTINEL);
    await notify(
      v.ctx(),
      'test.vault',
      { kind: 'member', id: MINIMAL.member.id },
      {},
      { direct: true },
    );
    const rows = await v.t.app.orm.em.fork().execute('select status, reason from notifications');
    expect(rows).toContainEqual({
      status: 'failed',
      reason: 'resend failed; its reason is withheld because resend.apiKey is held by the host.',
    });
    expect(await rawDatabase(v.t)).not.toContain(SENTINEL);
    expect(JSON.stringify(v.logs)).not.toContain(SENTINEL);
  });
  it('resolves only the webhook credential on each check and follows its rotation', async () => {
    const hook = { ref: 'mail/webhook' };
    expect((await v.admin('PATCH', '/resend', { webhookSecret: hook })).statusCode).toBe(200);
    const keys = ['first-hook', 'second-hook'].map(
      (s) => `whsec_${Buffer.from(s).toString('base64')}`,
    );
    v.resolver
      .mockClear()
      .mockImplementation(async (ref) => (ref === hook.ref ? (keys.shift() ?? null) : null));
    const check = async (secret: string) => {
      const body = JSON.stringify({ type: 'ignored' });
      return v.t.server.inject({
        method: 'POST',
        url: '/v1/webhooks/resend',
        body,
        headers: { 'content-type': 'application/json', ...signSvix(body, secret) },
      });
    };
    const first = keys[0] ?? '';
    const second = keys[1] ?? '';
    expect((await check(first)).statusCode).toBe(204);
    expect((await check(second)).statusCode).toBe(204);
    expect(v.resolver).toHaveBeenCalledTimes(2);
    expect(v.resolver.mock.calls.every((args) => args[1].purpose === 'resend.webhookSecret')).toBe(
      true,
    );
    expect((await check(second)).statusCode).toBe(401);
    expect(await serviceConfig(v.ctx(), 'resend', ['from'])).toEqual({
      from: 'hello@example.test',
    });
  });
});
