import { type Catalog, mergeCatalogs } from '@buffcore/i18n';
import { emailLanguages } from './lang/index.ts';
import alertsEn from './locales/alerts.en.ts';
import alertsEs from './locales/alerts.es.json' with { type: 'json' };
import automationEn from './locales/automation.en.ts';
import automationEs from './locales/automation.es.json' with { type: 'json' };
import consentEn from './locales/consent.en.ts';
import consentEs from './locales/consent.es.json' with { type: 'json' };
import devicesEn from './locales/devices.en.ts';
import devicesEs from './locales/devices.es.json' with { type: 'json' };
import en from './locales/en.ts';
import errorsEn from './locales/errors.en.ts';
import errorsEs from './locales/errors.es.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
import identityEn from './locales/identity.en.ts';
import identityEs from './locales/identity.es.json' with { type: 'json' };
import inboxEn from './locales/inbox.en.ts';
import inboxEs from './locales/inbox.es.json' with { type: 'json' };
import passwordEn from './locales/password.en.ts';
import passwordEs from './locales/password.es.json' with { type: 'json' };
import privacyEn from './locales/privacy.en.ts';
import privacyEs from './locales/privacy.es.json' with { type: 'json' };

export {
  codeStyle,
  defineEmail,
  type EmailContext,
  type EmailTemplate,
  paragraphs,
  type RenderedEmail,
  renderEmail,
  textStyle,
} from './email.tsx';
export * from './templates/alerts.tsx';
export * from './templates/automation.tsx';
export { consentReceipt } from './templates/consent.tsx';
export { pinChanged } from './templates/devices.tsx';
export { errorAlert } from './templates/errors.tsx';
export { accountExists, accountInvite, newDeviceCode, signInCode } from './templates/identity.tsx';
export * from './templates/inbox.tsx';
export * from './templates/password.tsx';
export * from './templates/privacy.tsx';

/**
 * Each area's templates live in `templates/<area>.tsx`, with their strings in
 * `locales/<area>.en.ts` and `<area>.es.json`, so no two slices edit the same file. To add an
 * area: write the three files, export its templates above, and add its catalog to the list.
 * v0.6's areas (`password`, `inbox`, `automation`) are exported whole, so their slices add
 * templates without touching this file.
 */
const areas: readonly Catalog[] = [
  { en: identityEn, es: identityEs },
  { en: errorsEn, es: errorsEs },
  { en: consentEn, es: consentEs },
  { en: passwordEn, es: passwordEs },
  { en: inboxEn, es: inboxEs },
  { en: automationEn, es: automationEs },
  { en: devicesEn, es: devicesEs },
  { en: privacyEn, es: privacyEs },
  { en: alertsEn, es: alertsEs },
];

/** The strings of BuffCore's core emails: English, Spanish and each language that has some. */
const merged = mergeCatalogs([{ en, es, ...emailLanguages }, ...areas]);
export const emailsCatalog: Catalog = { ...merged, en: merged.en ?? en };
