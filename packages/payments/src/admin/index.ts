// `@buffcore/payments/admin`: its section in the console, after the product's (the Owner only), and
// its view for the product's prototype.
import { defineAdminExtension } from '@buffcore/admin-shell';
import { listSubscriptions } from '../contract.ts';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { adminLanguages } from './i18n/lang/index.ts';
import { PaymentsScreen } from './PaymentsScreen.tsx';

export { PaymentsScreen } from './PaymentsScreen.tsx';
export { type PaymentsTab, PaymentsView, type PaymentsViewProps } from './PaymentsView.tsx';

export const catalog = { en, es };

export default defineAdminExtension({
  key: 'payments',
  sections: [
    {
      key: 'payments',
      label: 'payments.admin.rail',
      items: [
        {
          key: 'payments',
          path: '/ext/payments',
          label: 'payments.admin.rail',
          icon: 'credit-card',
          roles: listSubscriptions.roles,
          audit: true,
          screen: PaymentsScreen,
        },
      ],
    },
  ],
  catalog,
  languages: adminLanguages,
});
