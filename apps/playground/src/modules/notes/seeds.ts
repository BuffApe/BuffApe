import type { EntityManager } from '@buffcore/db';
import { seedPublished } from '@buffcore/modules/content';
import { MINIMAL, seedAccount, seedMember, seedPerson } from '@buffcore/modules/identity';
import type { App } from '@buffcore/server';
import { legal } from './legal-seeds.ts';
import { signInServices } from './sign-in-seeds.ts';

/** The seeded tip and its Spanish variant: fixed IDs, so tests and the admin console can find them. */
export const TIP = {
  item: '01928c6e-0000-7000-8000-000000000031',
  version: '01928c6e-0000-7000-8000-000000000032',
  set: '01928c6e-0000-7000-8000-000000000033',
  es: {
    item: '01928c6e-0000-7000-8000-000000000034',
    version: '01928c6e-0000-7000-8000-000000000035',
    set: '01928c6e-0000-7000-8000-000000000036',
  },
};

/** A named Owner and a viewer in the playground's `team` seed scenario. */
export async function team(em: EntityManager, app: App): Promise<void> {
  const ownerId = '01928c6e-0000-7000-8000-000000000041';
  const viewerId = '01928c6e-0000-7000-8000-000000000042';
  const accountId = '01928c6e-0000-7000-8000-000000000043';
  await seedPerson(em, app, {
    id: ownerId,
    name: 'Robin Lee',
    email: 'robin@example.test',
    locale: 'en',
    password: 'robin-sample-password',
  });
  await seedPerson(em, app, {
    id: viewerId,
    name: 'Dani Sol',
    email: 'dani@example.test',
    locale: 'es',
  });
  await seedAccount(em, app, { id: accountId, displayCode: 'TEAM42', ownerId });
  await seedMember(em, app, { accountId, userId: viewerId, role: 'viewer' });
}

/**
 * `minimal`: the tip `tip/welcome` in English, and its Spanish variant, each published by a
 * one-item set the Owner approved; the family consent's legal text in both (`legal-seeds.ts`); and,
 * in development, Sign in with Apple and Google from the `.env` (`sign-in-seeds.ts`).
 */
export async function minimal(em: EntityManager, app?: App): Promise<void> {
  const tip = { kind: 'tip', key: 'welcome', by: MINIMAL.owner.id };
  await seedPublished(em, {
    set: { id: TIP.set, displayId: 'CS-SEED01', kind: 'tips', title: 'Welcome tip' },
    by: tip.by,
    at: new Date('2026-01-01T00:00:00Z'),
    items: [
      {
        ...{ id: TIP.item, versionId: TIP.version, kind: tip.kind, key: tip.key, locale: 'en' },
        content: { text: 'Write one thing down today. Short notes are easy to find again.' },
      },
    ],
  });
  await seedPublished(em, {
    set: {
      ...{ id: TIP.es.set, displayId: 'CS-SEED02', kind: 'tips' },
      ...{ title: 'Welcome tip · Spanish', locale: 'es' },
    },
    by: tip.by,
    at: new Date('2026-01-02T00:00:00Z'),
    items: [
      {
        ...{ id: TIP.es.item, versionId: TIP.es.version, kind: tip.kind, key: tip.key },
        ...{ locale: 'es', sourceItemId: TIP.item, sourceVersionId: TIP.version },
        content: {
          text: 'Anota una cosa hoy. Las notas cortas son fáciles de volver a encontrar.',
        },
      },
    ],
  });
  await legal(em);
  await signInServices(em, app);
}
