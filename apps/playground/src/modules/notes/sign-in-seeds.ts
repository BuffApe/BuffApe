import type { EntityManager } from '@buffcore/db';
import { seedService } from '@buffcore/modules/ops';
import type { App } from '@buffcore/server';

/** The playground's `.env` names for Sign in with Apple's and Google's settings, by field. */
const FROM_ENV = {
  apple: {
    fields: {
      servicesId: 'PLAYGROUND_APPLE_SERVICES_ID',
      teamId: 'PLAYGROUND_APPLE_TEAM_ID',
      keyId: 'PLAYGROUND_APPLE_KEY_ID',
    },
    secrets: { privateKey: 'PLAYGROUND_APPLE_PRIVATE_KEY' },
  },
  google: {
    fields: { clientId: 'PLAYGROUND_GOOGLE_CLIENT_ID' },
    secrets: { clientSecret: 'PLAYGROUND_GOOGLE_CLIENT_SECRET' },
  },
};

/** The settings the `.env` gives, by field; one it leaves empty is left out. */
const read = (names: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(names)
      .map(([field, name]) => [field, process.env[name] ?? ''])
      .filter(([, value]) => value),
  );

/**
 * Development only: Sign in with Apple and Google set up from the playground's `.env` (never
 * committed), and left off for the Owner to test and turn on in Admin › Services, where a setting
 * the `.env` leaves empty is asked for (Apple's Services ID, until it exists). A provider already
 * set up there is left as it is.
 */
export async function signInServices(em: EntityManager, app?: App): Promise<void> {
  if (app?.env.APE_ENV !== 'development') return;
  for (const [key, names] of Object.entries(FROM_ENV)) {
    const values = { fields: read(names.fields), secrets: read(names.secrets) };
    if (Object.keys({ ...values.fields, ...values.secrets }).length > 0)
      await seedService(em, key, values);
  }
}
