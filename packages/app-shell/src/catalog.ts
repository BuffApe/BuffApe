import { type Catalog, mergeCatalogs } from '@buffcore/i18n';
import accountEn from './locales/account.en.ts';
import accountEs from './locales/account.es.json' with { type: 'json' };
import devicesEn from './locales/devices.en.ts';
import devicesEs from './locales/devices.es.json' with { type: 'json' };
import doorEn from './locales/door.en.ts';
import doorEs from './locales/door.es.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
import noticesEn from './locales/notices.en.ts';
import noticesEs from './locales/notices.es.json' with { type: 'json' };
import passwordEn from './locales/password.en.ts';
import passwordEs from './locales/password.es.json' with { type: 'json' };
import reportsEn from './locales/reports.en.ts';
import reportsEs from './locales/reports.es.json' with { type: 'json' };
import showcaseEn from './locales/showcase.en.ts';
import showcaseEs from './locales/showcase.es.json' with { type: 'json' };
import signupEn from './locales/signup.en.ts';
import signupEs from './locales/signup.es.json' with { type: 'json' };
import en from './strings.en.ts';

/**
 * The strings of the shell's areas, one catalog each, so no two slices edit the same file. To add
 * an area: write `locales/<area>.en.ts` (default export: the English messages) and
 * `locales/<area>.es.json`, import both here, and add `{ en: areaEn, es: areaEs }` to the list.
 */
const areas: readonly Catalog[] = [
  { en: devicesEn, es: devicesEs },
  { en: accountEn, es: accountEs },
  { en: reportsEn, es: reportsEs },
  { en: passwordEn, es: passwordEs },
  { en: noticesEn, es: noticesEs },
  { en: showcaseEn, es: showcaseEs },
  { en: signupEn, es: signupEs },
  { en: doorEn, es: doorEs },
];

/** The shell's own strings. A product can override any of them in its catalogs. */
const merged = mergeCatalogs([{ en, es }, ...areas]);
export const shellCatalog: Catalog = { ...merged, en: merged.en ?? en };
