import { defineProduct } from '@buffcore/config';
import { runSeeds, uuidv7 } from '@buffcore/db';
import type { T } from '@buffcore/i18n';
import { defineModule, type HttpClient, type ServiceDef } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { deviceRecipient, notificationKinds } from '../notifications/index.ts';
import { turnOff, turnOn } from '../ops/services-admin.ts';
import { deviceKindsModule, deviceOn, profileOn } from '../shared/test/kinds.ts';
import { pushModule } from './manifest.ts';
import type { PushMessage, PushProvider, PushTarget } from './providers/index.ts';

/** Test helpers for push: made-up providers that remember, a kind. */

export const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['push'],
});

/** A made-up device in profile mode, of the seeded account. */
export const DEVICE = uuidv7();

export const mia = actAs({
  kind: 'member',
  id: MINIMAL.member.id,
  accountIds: [MINIMAL.account.id],
});
export const olivia = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
export const tablet = actAs(deviceOn(DEVICE, MINIMAL.account.id));
export const tabletAsProfile = actAs(profileOn(DEVICE, MINIMAL.account.id, uuidv7()));

/** What each made-up provider was asked to send. */
export const sent: { key: string; token: PushTarget; message: PushMessage }[] = [];

/**
 * A made-up provider: a token whose value starts with `dead` is gone, `fail` is refused, `throw`
 * throws with an address in its message; anything else is sent.
 */
function provider(kind: PushProvider['kind'], key: string): PushProvider {
  const service: ServiceDef = {
    channel: 'push',
    label: `test.push.${key}`,
    fields: {},
    test: async () => ({ ok: true }),
  };
  return {
    kind,
    key,
    service,
    async send(_ctx, token, message) {
      sent.push({ key, token, message });
      if (token.value.startsWith('dead')) return { status: 'dead' };
      if (token.value.startsWith('fail')) return { status: 'failed', reason: 'quota_exceeded' };
      if (token.value.startsWith('throw')) throw new Error('Refused for owner@example.test');
      return { status: 'sent' };
    },
    ...(kind === 'web' ? { publicKey: () => 'made-up-public-key' } : {}),
  };
}

export const providers = [
  provider('fcm', 'test-fcm'),
  provider('apns', 'test-apns'),
  provider('web', 'test-web'),
];

const text = (data: { title: string }, t: T) => ({
  title: t('test.push.title', data),
  body: t('test.push.body'),
  link: '/notes',
});

export const testing = defineModule({
  key: 'testing',
  description: 'Test helpers: an actor from a header, a kind with push, a device recipient.',
  contributes: [
    notificationKinds.add({
      'test.note_ready': { to: ['member', 'operator', 'device'], channels: ['push'], text },
    }),
    deviceRecipient.add(async (_ctx, { deviceId }) =>
      deviceId === DEVICE ? { accountId: MINIMAL.account.id, profileLocale: null } : null,
    ),
  ],
  catalog: {
    en: { 'test.push.title': 'Your note {title} is ready', 'test.push.body': 'Open it.' },
    es: { 'test.push.title': 'Tu nota {title} está lista', 'test.push.body': 'Ábrela.' },
  },
});

/** An app with push on, its made-up providers (or the ones given), and the minimal seed. */
export async function pushApp(
  env?: Record<string, string>,
  options: { providers?: PushProvider[]; http?: HttpClient } = {},
): Promise<TestApp> {
  const modules = buffcoreModules(product).map((m) =>
    m.key === 'push' ? pushModule({ providers: options.providers ?? providers }) : m,
  );
  const t = await createTestApp({
    // Devices' kinds and its answer to which device a caller acts from.
    modules: [...modules, testing, deviceKindsModule],
    product,
    ...(env ? { env } : {}),
    ...(options.http ? { http: options.http } : {}),
  });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  return t;
}

/** Turn the made-up services on (the ones named) and the rest off, as the Owner. */
export async function servicesOn(t: TestApp, ...keys: string[]): Promise<void> {
  const ctx = t.app.ctx({ actor: { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] } });
  for (const { key } of providers) await (keys.includes(key) ? turnOn : turnOff)(ctx, key);
  await ctx.em.flush();
}
