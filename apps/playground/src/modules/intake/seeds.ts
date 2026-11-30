import type { EntityManager } from '@buffcore/db';
import { seedConsent } from '@buffcore/modules/consent';
import { seedPublished } from '@buffcore/modules/content';
import { MINIMAL } from '@buffcore/modules/identity';
import type { App } from '@buffcore/server';
import { IntakeAnswer } from './entity.ts';
import { exampleI18n, RESPONDENTS } from './example.ts';

async function legal(em: EntityManager) {
  await seedPublished(em, {
    set: {
      id: '01928c6e-0000-7000-8000-000000000621',
      displayId: 'CS-INTAKE',
      kind: 'legal',
      title: exampleI18n.t('en', 'intake.consent.title'),
    },
    by: MINIMAL.owner.id,
    at: new Date('2026-01-04T00:00:00Z'),
    items: ['en', 'es'].map((locale, i) => ({
      id: `01928c6e-0000-7000-8000-00000000062${2 + i * 2}`,
      versionId: `01928c6e-0000-7000-8000-00000000062${3 + i * 2}`,
      kind: 'legal',
      key: 'consent.intake_email',
      locale,
      content: {
        title: exampleI18n.t(locale, 'intake.consent.title'),
        body: exampleI18n.t(locale, 'intake.consent.body'),
      },
    })),
  });
}

export async function minimal(em: EntityManager, app: App): Promise<void> {
  if (await em.count(IntakeAnswer, {})) return;
  for (const r of RESPONDENTS) {
    em.create(IntakeAnswer, { accountId: r.accountId, userId: r.userId, frequency: r.frequency });
  }
  await em.flush();
  await legal(em);
  for (const r of RESPONDENTS.filter((r) => r.agreed)) {
    await seedConsent(em, app, { accountId: r.accountId, kind: 'intake_email', givenBy: r.userId });
  }
}
