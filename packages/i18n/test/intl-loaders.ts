import type { IntlLoaders } from '../src/ensure-intl.ts';

export const intlLoaders = {
  DisplayNames: [
    () => import('@formatjs/intl-displaynames/locale-data/en.js'),
    () => import('@formatjs/intl-displaynames/locale-data/es.js'),
  ],
  ListFormat: [
    () => import('@formatjs/intl-listformat/locale-data/en.js'),
    () => import('@formatjs/intl-listformat/locale-data/es.js'),
  ],
  PluralRules: [
    () => import('@formatjs/intl-pluralrules/locale-data/en.js'),
    () => import('@formatjs/intl-pluralrules/locale-data/es.js'),
  ],
  RelativeTimeFormat: [
    () => import('@formatjs/intl-relativetimeformat/locale-data/en.js'),
    () => import('@formatjs/intl-relativetimeformat/locale-data/es.js'),
  ],
} satisfies IntlLoaders;
