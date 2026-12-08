// `@buffcore/feedback/admin`: its section in the console, after the product's (the Owner only), and
// its view for the product's prototype.
import { defineAdminExtension } from '@buffcore/admin-shell';
import { listFeedback } from '../contract.ts';
import { FeedbackScreen } from './FeedbackScreen.tsx';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { adminLanguages } from './i18n/lang/index.ts';

export { FeedbackScreen } from './FeedbackScreen.tsx';
export { type FeedbackRow, FeedbackView, type FeedbackViewProps } from './FeedbackView.tsx';

export const catalog = { en, es };

export default defineAdminExtension({
  key: 'feedback',
  sections: [
    {
      key: 'feedback',
      label: 'feedback.admin.rail',
      items: [
        {
          key: 'items',
          path: '/ext/feedback',
          label: 'feedback.admin.rail',
          icon: 'mail',
          roles: listFeedback.roles,
          audit: true,
          screen: FeedbackScreen,
        },
      ],
    },
  ],
  catalog,
  languages: adminLanguages,
});
