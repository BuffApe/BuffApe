import type { EntityManager } from '@buffcore/db';
import { seedPublished } from '@buffcore/modules/content';
import { MINIMAL } from '@buffcore/modules/identity';

/** The family consent's legal text, in English and Spanish: fixed IDs, like the tip's. */
export const LEGAL = {
  set: '01928c6e-0000-7000-8000-000000000041',
  en: {
    item: '01928c6e-0000-7000-8000-000000000042',
    version: '01928c6e-0000-7000-8000-000000000043',
  },
  es: {
    item: '01928c6e-0000-7000-8000-000000000044',
    version: '01928c6e-0000-7000-8000-000000000045',
  },
};

/** Made-up wording for a sample product: a real product's legal texts come from a lawyer. */
const TEXTS = {
  en: {
    title: 'Consent for a profile',
    body: 'You are the grown-up responsible for this profile, and you agree that it may use the playground on shared devices.\n\nIts notes stay in your account. You can read them, download a copy and delete them at any time, and you can withdraw this consent in your account.',
  },
  es: {
    title: 'Consentimiento para un perfil',
    body: 'Eres la persona adulta responsable de este perfil y aceptas que use el playground en dispositivos compartidos.\n\nSus notas se quedan en tu cuenta. Puedes leerlas, descargar una copia y borrarlas cuando quieras, y puedes retirar este consentimiento en tu cuenta.',
  },
};

/**
 * `minimal`: the `consent.family` legal text in English and Spanish, published by one set the
 * Owner approved, so the family consent can be given in either language.
 */
export async function legal(em: EntityManager): Promise<void> {
  const item = (locale: 'en' | 'es') => ({
    id: LEGAL[locale].item,
    versionId: LEGAL[locale].version,
    kind: 'legal',
    key: 'consent.family',
    locale,
    content: TEXTS[locale],
    ...(locale === 'es' ? { sourceItemId: LEGAL.en.item, sourceVersionId: LEGAL.en.version } : {}),
  });
  await seedPublished(em, {
    set: { id: LEGAL.set, displayId: 'CS-SEED03', kind: 'legal', title: 'Family consent' },
    by: MINIMAL.owner.id,
    at: new Date('2026-01-03T00:00:00Z'),
    items: [item('en'), item('es')],
  });
}
