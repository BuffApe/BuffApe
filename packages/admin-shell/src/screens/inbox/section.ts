// The Inbox section of the rail: one queue for everything that needs a person. Reviews (content
// sets), Safety (flags), Support (reports) and Alerts. Held calls are in Automation › Approvals.
import type { AdminSection } from '../../registry.ts';
import { AlertsScreen } from './AlertsScreen.tsx';
import { InboxScreen } from './InboxScreen.tsx';
import { INBOX_PATH } from './navigate.ts';
import { SafetyScreen } from './SafetyScreen.tsx';
import { SupportScreen } from './SupportScreen.tsx';

const owner = ['owner'] as const;

export const inboxSection: AdminSection = {
  key: 'inbox',
  label: 'admin.rail.inbox',
  items: [
    {
      key: 'reviews',
      path: INBOX_PATH,
      label: 'admin.rail.reviews',
      icon: 'inbox',
      roles: owner,
      screen: InboxScreen,
    },
    {
      key: 'safety',
      path: '/inbox/safety',
      label: 'admin.rail.safety',
      icon: 'shield-check',
      roles: owner,
      screen: SafetyScreen,
    },
    {
      key: 'support',
      path: '/inbox/support',
      label: 'admin.rail.support',
      icon: 'circle-help',
      roles: owner,
      screen: SupportScreen,
    },
    {
      key: 'alerts',
      path: '/inbox/alerts',
      label: 'admin.rail.alerts',
      icon: 'circle-alert',
      roles: owner,
      screen: AlertsScreen,
    },
  ],
};
