import { defineModule, type ModuleManifest } from '@buffcore/server';
import { contentKinds } from '../content/index.ts';
import { missingConsents } from './check.ts';
import { type ConsentConfig, checkConsentConfig, setConsentConfig } from './config.ts';
import { Consent } from './entities.ts';
import { LEGAL_KIND, legalKind } from './legal.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { consentMissing } from './points.ts';
import { privacyHooks } from './privacy.ts';
import { receiptJob } from './receipt.ts';
import { routes } from './routes.ts';

/** The `consent` feature (PRIVACY_SECURITY.md): ask for consent and record it. */
export function consentModule(config: ConsentConfig): ModuleManifest {
  checkConsentConfig(config);
  const aboutProfiles = Object.values(config.kinds).some((k) => k.about === 'profile');
  const manifest = defineModule({
    key: 'consent',
    description:
      "Consent: the product's kinds and verification methods; each record keeps the account, the profile, the exact version of the legal text and the language it was read in, who gave it and when, the method's evidence reference, and its withdrawal. Legal texts are `legal` content items, one per language, translated by people only. A required kind keeps a profile out of devices and live sessions until it is given; product routes call `requireConsent`.",
    // A kind about a profile needs the profiles to name.
    ...(aboutProfiles ? { requires: { modules: ['profiles'] } } : {}),
    entities: [Consent],
    migrations,
    routes,
    jobs: [receiptJob],
    contributes: [
      contentKinds.add({ [LEGAL_KIND]: legalKind }),
      consentMissing.add(missingConsents),
      ...privacyHooks,
    ],
    catalog: { en, es },
  });
  setConsentConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default consentModule({ kinds: {}, methods: {} });
