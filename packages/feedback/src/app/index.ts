// `@buffcore/feedback/app`: the "Send feedback" screen, wired and as a view (for the product's
// prototype), and its strings for the app shell. The product's route is one line:
// `export { FeedbackScreen as default } from '@buffcore/feedback/app';`.
import { defineAppExtension } from '@buffcore/app-shell';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { appLanguages } from './i18n/lang/index.ts';

export { FeedbackScreen } from './FeedbackScreen.tsx';
export { FeedbackView, type FeedbackViewProps } from './FeedbackView.tsx';

export const catalog = { en, es };

export default defineAppExtension({ key: 'feedback', catalog, languages: appLanguages });
