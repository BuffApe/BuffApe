// BuffCore's own tabs on an account, after the product's: Devices and Consent with their features,
// Privacy and Messages always (their modules are core). Owner only, as the account's page is.
import type { PeopleTab, ProductInfo } from '../../../admin-context.ts';
import { ConsentTab } from './ConsentTab.tsx';
import { DevicesTab } from './DevicesTab.tsx';
import { MessagesTab } from './MessagesTab.tsx';
import { PrivacyTab } from './PrivacyTab.tsx';

const tabs: readonly (PeopleTab & { feature?: string })[] = [
  { key: 'devices', label: 'admin.people.tabs.devices', screen: DevicesTab, feature: 'devices' },
  { key: 'consent', label: 'admin.people.tabs.consent', screen: ConsentTab, feature: 'consent' },
  { key: 'privacy', label: 'admin.people.tabs.privacy', screen: PrivacyTab },
  { key: 'messages', label: 'admin.people.tabs.messages', screen: MessagesTab },
];

export function coreAccountTabs(product: ProductInfo): PeopleTab[] {
  return tabs
    .filter((tab) => !tab.feature || product.features.includes(tab.feature))
    .map(({ key, label, screen }) => ({ key, label, screen }));
}
