// `@buffcore/waitlist/app`: the public launch page and the status page, wired and as views (for
// the product's prototype), and their strings for the app shell. The product's route shows
// `WaitlistScreen` inside `<AppShell open>`: nobody signs in to join.
import { defineAppExtension } from '@buffcore/app-shell';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { appLanguages } from './i18n/lang/index.ts';

export { WaitlistLaunchView, type WaitlistLaunchViewProps } from './WaitlistLaunchView.tsx';
export { WaitlistScreen, type WaitlistScreenProps } from './WaitlistScreen.tsx';
export { WaitlistStatusView, type WaitlistStatusViewProps } from './WaitlistStatusView.tsx';

export const catalog = { en, es };

export default defineAppExtension({ key: 'waitlist', catalog, languages: appLanguages });
