// `@buffcore/waitlist/admin`: its section in the console, at the end of BuffCore's Members group
// (the Owner only), and its view for the product's prototype.
import { defineAdminExtension } from '@buffcore/admin-shell';
import { listEntries } from '../contract.ts';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { adminLanguages } from './i18n/lang/index.ts';
import { WaitlistScreen } from './WaitlistScreen.tsx';

export { WaitlistScreen } from './WaitlistScreen.tsx';
export {
  type WaitlistRow,
  type WaitlistSummary,
  WaitlistView,
  type WaitlistViewProps,
} from './WaitlistView.tsx';

export const catalog = { en, es };

export default defineAdminExtension({
  key: 'waitlist',
  sections: [
    {
      key: 'waitlist',
      label: 'waitlist.admin.rail',
      group: 'admin.rail.group.members',
      items: [
        {
          key: 'entries',
          path: '/ext/waitlist',
          label: 'waitlist.admin.rail',
          icon: 'users',
          roles: listEntries.roles,
          audit: true,
          screen: WaitlistScreen,
        },
      ],
    },
  ],
  catalog,
  languages: adminLanguages,
});
