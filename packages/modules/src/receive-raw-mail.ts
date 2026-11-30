import { randomBytes } from 'node:crypto';
import type { Actor } from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { MINIMAL } from './identity/seeds.ts';
import { INBOUND_PATH } from './notifications/inbound.ts';
import { serviceConfig } from './ops/index.ts';
import { setFields, turnOn } from './ops/services-admin.ts';

/**
 * A test helper for products that answer `onInboundMail` (exported by `@buffcore/modules/testing`):
 * posts a raw message to the test app's `post` source, as a provider would. It turns the `inbound`
 * service on first (source `post`, a made-up secret) when it is not on at all, so one call is enough.
 */
export interface RawMailOptions {
  /** The envelope recipients; default one address. */
  to?: string | readonly string[];
  spam?: 'pass' | 'fail' | 'unknown';
  virus?: 'pass' | 'fail' | 'unknown';
  /** The shared secret to send: needed when the service was set up another way, or to test a refusal. */
  secret?: string;
}

/** What `receiveRawMail` returns: the test server’s own answer (named from `TestApp`, so the declaration emit needs no other package). */
export type RawMailResponse = Awaited<ReturnType<TestApp['server']['inject']>>;

const secrets = new WeakMap<object, string>();

export async function receiveRawMail(
  t: TestApp,
  raw: string | Buffer,
  options: RawMailOptions = {},
): Promise<RawMailResponse> {
  const ctx = t.app.ctx({
    actor: { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] } as Actor,
  });
  if (!(await serviceConfig(ctx, 'inbound', ['source']))) {
    const made = randomBytes(24).toString('hex');
    await setFields(ctx, 'inbound', { source: 'post', sharedSecret: made });
    await turnOn(ctx, 'inbound');
    secrets.set(t.app, made);
  }
  const secret = options.secret ?? secrets.get(t.app) ?? '';
  const to = [options.to ?? 'inbox@example.test'].flat().join(',');
  return t.server.inject({
    method: 'POST',
    url: `${INBOUND_PATH}/post`,
    headers: {
      'content-type': 'message/rfc822',
      'x-inbound-secret': secret,
      'x-inbound-to': to,
      ...(options.spam ? { 'x-inbound-spam': options.spam } : {}),
      ...(options.virus ? { 'x-inbound-virus': options.virus } : {}),
    },
    body: typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw,
  });
}
