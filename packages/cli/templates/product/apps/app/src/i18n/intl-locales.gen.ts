// Written by `ape i18n generate` from the locales in buffcore.config.ts: never edit it.
import type { IntlLoaders } from '@buffcore/i18n';

export const intlLoaders: IntlLoaders =
  process.env.EXPO_OS === 'web'
    ? {}
    : {
        DisplayNames: [() => import('@formatjs/intl-displaynames/locale-data/en.js')],
        ListFormat: [() => import('@formatjs/intl-listformat/locale-data/en.js')],
        PluralRules: [() => import('@formatjs/intl-pluralrules/locale-data/en.js')],
        RelativeTimeFormat: [() => import('@formatjs/intl-relativetimeformat/locale-data/en.js')],
      };
