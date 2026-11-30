import { defineProduct } from '@buffcore/config';
import { route } from '@buffcore/contracts';
import { DEVICE_HEADER, PROFILE_HEADER } from '@buffcore/contracts/devices';
import { defineModule, handle, type ModuleManifest } from '@buffcore/server';
import { z } from 'zod';
import { consentMissing } from '../consent/index.ts';
import { Account } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { Profile } from '../profiles/entities.ts';
import { actAs, createProductTestApp, owner as ownerActor, type TestApp } from '../testing.ts';
import type { DevicesConfig } from './config.ts';

/**
 * Test helpers for the devices tests: a product with profiles and devices, made-up people (the
 * identity and profiles seeds, and another account with one profile), a member who signs in for
 * real, and a stand-in for the consent feature.
 */

export const OTHER = {
  account: '01928c6e-0000-7000-8000-0000000000b1',
  member: '01928c6e-0000-7000-8000-0000000000b2',
  profile: '01928c6e-0000-7000-8000-0000000000b3',
};

/** Profiles the stand-in consent feature says lack the product's required `parental` consent. */
export const unconsented = new Set<string>();

/** Who the server says is acting: a route a device may call. */
const whoami = route({
  method: 'GET',
  path: '/v1/test/whoami',
  response: z.object({
    kind: z.string(),
    id: z.string(),
    accountId: z.string().optional(),
    accountIds: z.array(z.string()).optional(),
    locale: z.string().optional(),
    claims: z.record(z.string(), z.unknown()).optional(),
  }),
  actors: ['device', 'profile'],
  name: 'get_whoami',
  description: 'Read the current actor and its claims to test device and profile authentication.',
  closedBecause: 'A test-only actor probe',
});

/** An operator's route that names the device kinds: they still never pass its roles. */
const staffOnly = route({
  method: 'GET',
  path: '/v1/admin/test/whoami',
  response: z.object({ kind: z.string() }),
  roles: ['owner'],
  actors: ['device', 'profile'],
  name: 'get_staff_whoami',
  description:
    'Read the current operator actor kind to test that device and profile actors cannot pass roles.',
  closedBecause: "An operator's console action",
});

const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [
    handle(whoami, async (_req, ctx) => JSON.parse(JSON.stringify(ctx.actor))),
    handle(staffOnly, async (_req, ctx) => ({ kind: ctx.actor?.kind ?? '' })),
  ],
});

/** The stand-in consent feature: only what devices asks it. */
const consent = defineModule({
  key: 'consent',
  description: 'Test helper: the profiles that lack the required consent.',
  contributes: [
    consentMissing.add(async (_ctx, { profileId }) =>
      unconsented.has(profileId) ? ['parental'] : [],
    ),
  ],
});

// Operators act through the test kit's header here; members sign in for real.
export const owner = actAs(ownerActor);
export const otherMember = actAs({ kind: 'member', id: OTHER.member, accountIds: [OTHER.account] });

/** A device's headers: its grant, and the profile it acts as if one is picked. */
export const device = (secret: string, profileId?: string) => ({
  [DEVICE_HEADER]: secret,
  ...(profileId ? { [PROFILE_HEADER]: profileId } : {}),
});

/**
 * A whole app with profiles and devices on, seeded, plus another account with one profile; `extra`
 * modules too (e.g. one that declares a content kind).
 */
export async function devicesApp(
  devices: DevicesConfig,
  extra: ModuleManifest[] = [],
): Promise<TestApp> {
  const product = defineProduct({
    name: 'test',
    buffcore: '0.5.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: ['profiles', 'devices'],
  });
  const profiles = { displayPrefix: 'T', settings: z.object({}) };
  const t = await createProductTestApp({
    modules: [...buffcoreModules(product, { profiles, devices }), testing, consent, ...extra],
    product,
  });
  const em = t.app.orm.em.fork();
  em.create(Account, { id: OTHER.account, displayId: 'T-OTHER1', kind: 'default' });
  em.create(Profile, {
    id: OTHER.profile,
    displayId: 'T-OTHER2',
    accountId: OTHER.account,
    displayName: 'Kai Other',
    locale: 'es',
    settings: {},
  });
  await em.flush();
  return t;
}

/** Sign the seeded member in through the sign-in library: their session cookie. */
export async function signInMember(t: TestApp): Promise<string> {
  const res = await t.server.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
    headers: { origin: t.app.env.APE_APP_URL },
  });
  if (res.statusCode !== 200) throw new Error(`sign-in failed: ${res.statusCode}`);
  return [res.headers['set-cookie'] ?? []]
    .flat()
    .map((c) => c.split(';')[0])
    .join('; ');
}

/** The seeded member sets the account's PIN (profile mode needs one first): a recent sign-in. */
export async function setPin(t: TestApp, cookie: string, pin: string): Promise<void> {
  const res = await t.server.inject({
    method: 'PUT',
    url: `/v1/accounts/${MINIMAL.account.id}/pin`,
    headers: { cookie },
    payload: { pin },
  });
  if (res.statusCode !== 200) throw new Error(`setting the PIN failed: ${res.statusCode}`);
}
