export { type ConsentTarget, requireConsent } from './check.ts';
export {
  type ConsentConfig,
  type ConsentKind,
  type ConsentMethod,
  consentConfig,
  SEED_METHOD,
  TEST_METHOD,
} from './config.ts';
export { Consent } from './entities.ts';
export { type SeedConsent, seedConsent } from './give.ts';
export { LEGAL_KIND } from './legal.ts';
export { consentModule, default } from './manifest.ts';
export {
  consentMissing,
  onConsentWithdrawn,
  refuseUnconsented,
  type WithdrawnConsent,
} from './points.ts';
export { listRecords } from './records.ts';
