import { createAppShell } from '@buffcore/app-shell';
import product from '../../../buffcore.config.ts';
import { extensions } from './extensions.gen.ts';
import { fonts } from './fonts.ts';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { intlLoaders } from './i18n/intl-locales.gen.ts';

/** {{name}} on the app shell: its API, its languages and its strings. */
export const { AppShell, api, PrototypeFonts } = createAppShell({
  api: { baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:{{block}}00' },
  product,
  intlLoaders,
  catalogs: [{ en, es }],
  // What the extensions give the app (`ape add` writes the list); their screens are routes.
  extensions,
  fonts,
  release: '{{buffcore}}',
});
