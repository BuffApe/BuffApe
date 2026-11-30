import { createAppShell } from '@buffcore/app-shell';
import product from '../../buffcore.config.ts';
import { extensions } from './extensions.gen.ts';
import { FirstNote } from './first-note.tsx';
import { fonts } from './fonts.ts';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { intlLoaders } from './i18n/intl-locales.gen.ts';

/**
 * The playground on the app shell: its API, its languages and its strings, and shared devices
 * with the digits the server's `devices` configuration gives (`src/devices.ts`), and its own first
 * screen after sign-up (the first note).
 */
export const { AppShell, api, PrototypeFonts } = createAppShell({
  api: { baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:4300' },
  product,
  intlLoaders,
  catalogs: [{ en, es }],
  extensions,
  fonts,
  release: '0.1.0',
  devices: { pairing: { digits: 6 }, gate: { digits: 4 } },
  welcome: FirstNote,
  console: process.env.EXPO_PUBLIC_ADMIN_URL ?? 'http://127.0.0.1:4301',
});
