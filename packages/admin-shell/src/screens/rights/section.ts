// "Who can do what" in the rail: one screen on its own, after People, shown to whoever holds the
// right to change rights in their account (`GET /v1/me`; an account's Owner by default).
import type { AdminSection } from '../../registry.ts';
import { rightsAccount } from './map.ts';
import { RightsScreen } from './RightsScreen.tsx';

export const rightsSection: AdminSection = {
  key: 'rights',
  items: [
    {
      key: 'rights',
      path: '/rights',
      label: 'admin.rights.title',
      icon: 'shield-check',
      shown: (me) => Boolean(rightsAccount(me)),
      screen: RightsScreen,
    },
  ],
};
