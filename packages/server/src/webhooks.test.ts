import { describe, expect, it } from 'vitest';
import { signSvix, signWebhook, verifyWebhook, WEBHOOK_TOLERANCE_S } from './webhooks.ts';

/** A made-up signing secret in Svix's form; no provider issued it. */
const SECRET = `whsec_${Buffer.from('made-up-signing-secret-0123456789').toString('base64')}`;
const OTHER = `whsec_${Buffer.from('another-made-up-secret-9876543210').toString('base64')}`;
const BODY = '{"type":"email.delivered","data":{"email_id":"made-up-id"}}';
const NOW = Date.UTC(2026, 9, 12, 12, 0, 0);

const check = (headers: Record<string, string>, body = BODY, secret = SECRET, now = NOW) =>
  verifyWebhook('svix', { headers, body }, secret, now);

describe('Standard Webhooks', () => {
  it('signs webhook headers and refuses changed bodies, IDs, keys and missing headers', () => {
    const headers = signWebhook(BODY, SECRET, 'delivery_fixture');
    const check = (signed = headers, body = BODY, secret = SECRET) =>
      verifyWebhook('standard', { headers: signed, body }, secret);
    expect(check()).toBe(true);
    expect(check(headers, `${BODY} `)).toBe(false);
    expect(check(headers, BODY, OTHER)).toBe(false);
    expect(check({ ...headers, 'webhook-id': 'other' })).toBe(false);
    for (const key of ['webhook-id', 'webhook-timestamp', 'webhook-signature']) {
      const { [key]: _, ...missing } = headers;
      expect(check(missing)).toBe(false);
    }
    expect(check(signSvix(BODY, SECRET))).toBe(false);
  });

  it('refuses expired signatures and tampered timestamps, and accepts rotation', () => {
    const headers = signWebhook(BODY, SECRET, 'delivery_fixture');
    const at = Number(headers['webhook-timestamp']) * 1000;
    expect(verifyWebhook('standard', { headers, body: BODY }, SECRET, at + 301_000)).toBe(false);
    expect(
      verifyWebhook(
        'standard',
        { headers: { ...headers, 'webhook-timestamp': 'x' }, body: BODY },
        SECRET,
      ),
    ).toBe(false);
    const old = signWebhook(BODY, OTHER, 'delivery_fixture');
    expect(
      verifyWebhook(
        'standard',
        {
          headers: {
            ...headers,
            'webhook-signature': `${old['webhook-signature']} ${headers['webhook-signature']}`,
          },
          body: BODY,
        },
        SECRET,
      ),
    ).toBe(true);
  });
});

describe('verifyWebhook (svix)', () => {
  it('accepts a body signed by the secret within the tolerance', () => {
    expect(check(signSvix(BODY, SECRET, { at: NOW }))).toBe(true);
    expect(check(signSvix(BODY, SECRET, { at: NOW - 60_000 }))).toBe(true);
  });

  it('accepts any one valid signature while a secret rotates', () => {
    const old = signSvix(BODY, OTHER, { at: NOW });
    const current = signSvix(BODY, SECRET, { at: NOW });
    const headers = {
      ...current,
      'svix-signature': `${old['svix-signature']} ${current['svix-signature']}`,
    };
    expect(check(headers)).toBe(true);
  });

  it('refuses another secret, a changed body, a changed id and a bad signature', () => {
    expect(check(signSvix(BODY, OTHER, { at: NOW }))).toBe(false);
    expect(check(signSvix(BODY, SECRET, { at: NOW }), BODY.replace('delivered', 'bounced'))).toBe(
      false,
    );
    expect(check({ ...signSvix(BODY, SECRET, { at: NOW }), 'svix-id': 'msg_other' })).toBe(false);
    expect(check({ ...signSvix(BODY, SECRET, { at: NOW }), 'svix-signature': 'v1,AAAA' })).toBe(
      false,
    );
    const signed = signSvix(BODY, SECRET, { at: NOW });
    const v2 = signed['svix-signature']?.replace('v1,', 'v2,') ?? '';
    expect(check({ ...signed, 'svix-signature': v2 })).toBe(false);
  });

  it('refuses a timestamp outside the tolerance, either way', () => {
    const late = NOW - (WEBHOOK_TOLERANCE_S + 1) * 1000;
    const early = NOW + (WEBHOOK_TOLERANCE_S + 1) * 1000;
    expect(check(signSvix(BODY, SECRET, { at: late }))).toBe(false);
    expect(check(signSvix(BODY, SECRET, { at: early }))).toBe(false);
  });

  it('refuses missing headers, a malformed timestamp and an empty secret', () => {
    const signed = signSvix(BODY, SECRET, { at: NOW });
    for (const name of ['svix-id', 'svix-timestamp', 'svix-signature']) {
      const { [name]: _, ...rest } = signed;
      expect(check(rest)).toBe(false);
    }
    expect(check({ ...signed, 'svix-timestamp': '12e9' })).toBe(false);
    expect(check(signed, BODY, '')).toBe(false);
    expect(check(signed, BODY, 'whsec_')).toBe(false);
  });

  it('reads the clock when none is given', () => {
    expect(verifyWebhook('svix', { headers: signSvix(BODY, SECRET), body: BODY }, SECRET)).toBe(
      true,
    );
  });
});
