import { sendMail } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OpsService } from '../ops/entities.ts';
import { forgetServices } from '../ops/services.ts';
import { mail, REF, SENTINEL, vaultApp } from '../ops/test/vault.ts';

const fake = vi.hoisted(() => ({
  options: [] as unknown[],
  send: vi.fn(async () => ({ messageId: 'smtp-sent', response: '250 queued as sent' })),
  close: vi.fn(),
}));
vi.mock('nodemailer', () => ({
  createTransport: (options: unknown) => {
    fake.options.push(options);
    return { sendMail: fake.send, close: fake.close };
  },
}));

describe('SMTP with a host password reference', () => {
  let v: Awaited<ReturnType<typeof vaultApp>>;
  beforeAll(async () => {
    v = await vaultApp();
    expect(
      (
        await v.admin('PATCH', '/smtp', {
          host: 'smtp.example.test',
          port: '465',
          security: 'tls',
          user: 'login',
          from: 'hello@example.test',
          password: REF,
        })
      ).statusCode,
    ).toBe(200);
    expect((await v.admin('POST', '/smtp/on')).statusCode).toBe(200);
  });
  afterAll(async () => {
    await v?.t.close();
  });
  it('opens each transport with the current password and closes it after the action', async () => {
    v.resolver.mockResolvedValueOnce('first').mockResolvedValueOnce('second');
    await sendMail(v.t.app, mail);
    await sendMail(v.t.app, mail);
    expect(fake.options).toMatchObject([{ auth: { pass: 'first' } }, { auth: { pass: 'second' } }]);
    expect(fake.close).toHaveBeenCalledTimes(2);
    expect(v.resolver).toHaveBeenCalledTimes(2);
    expect(v.resolver.mock.calls.every((call) => call[1].purpose === 'smtp.password')).toBe(true);
  });
  it('refuses after a warm use and scrubs both sends and tests with provider errors that echo the value', async () => {
    v.resolver.mockResolvedValue(null);
    await expect(sendMail(v.t.app, mail)).rejects.toMatchObject({
      code: 'service_secret_unavailable',
    });
    expect(fake.options).toHaveLength(2);
    expect(v.t.app.outbox).toEqual([]);
    v.resolver.mockResolvedValue(SENTINEL);
    fake.send.mockRejectedValue(new Error(SENTINEL));
    await expect(sendMail(v.t.app, mail)).rejects.toThrow(
      'smtp failed; its reason is withheld because smtp.password is held by the host.',
    );
    const result = await v.admin('POST', '/smtp/test');
    expect(result.json().lastTest).toMatchObject({
      ok: false,
      reason: 'smtp failed; its reason is withheld because smtp.password is held by the host.',
    });
    expect(result.body).not.toContain(SENTINEL);
    expect(JSON.stringify(v.logs)).not.toContain(SENTINEL);
  });
  it('passes a restored literal password to the transport exactly as stored', async () => {
    const em = v.t.app.orm.em.fork();
    const row = await em.findOneOrFail(OpsService, { key: 'smtp' });
    row.secrets = JSON.stringify({ password: ' opaque-password ' });
    await em.flush();
    forgetServices(v.t.app);
    delete v.t.app.resolveSecret;
    fake.send.mockResolvedValue({ messageId: 'smtp-sent', response: '250 queued as sent' });
    const count = v.resolver.mock.calls.length;
    await sendMail(v.t.app, mail);
    expect(fake.options.at(-1)).toMatchObject({ auth: { pass: ' opaque-password ' } });
    expect(v.resolver).toHaveBeenCalledTimes(count);
  });
});
