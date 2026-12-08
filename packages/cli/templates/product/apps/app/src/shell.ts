import { createAppShell } from '@buffcore/app-shell';
import product from '../../../buffcore.config.ts';
import { extensions } from './extensions.gen.ts';
import { fonts } from './fonts.ts';
import { messages } from './i18n/catalogs.gen.ts';
import { intlLoaders } from './i18n/intl-locales.gen.ts';

/** {{name}} on the app shell: its API, its languages and its strings. */
export const { AppShell, api, PrototypeFonts } = createAppShell({
  api: { baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:{{block}}00' },
  product,
  intlLoaders,
  catalogs: [messages],
  // What the extensions give the app (`ape add` writes the list); their screens are routes.
  extensions,
  fonts,
  release: '{{buffcore}}',
});
