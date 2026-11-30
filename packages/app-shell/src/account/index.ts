/**
 * The member's account screens, as views (props in, UI out): consent, the consents given,
 * devices, notification settings and the list, and privacy (a copy of the data, deletion); and the
 * user door: AI clients, the page that allows one, API keys, and the asks answered among the
 * notifications. Each `…Screen` is its view wired to its routes.
 */

export { type Answering, type AskItem, AsksList, type AsksListProps } from './AsksList.tsx';
export { ClientConsentScreen, type ClientConsentScreenProps } from './ClientConsentScreen.tsx';
export {
  ClientConsentView,
  type ClientConsentViewProps,
} from './ClientConsentView.tsx';
export { ClientsScreen, type ClientsScreenProps } from './ClientsScreen.tsx';
export { type AiClient, ClientsView, type ClientsViewProps } from './ClientsView.tsx';
export { ConsentScreen, type ConsentScreenProps } from './ConsentScreen.tsx';
export { ConsentsScreen, type ConsentsScreenProps } from './ConsentsScreen.tsx';
export { type ConsentItem, ConsentsView, type ConsentsViewProps } from './ConsentsView.tsx';
export { type ConsentText, ConsentView, type ConsentViewProps } from './ConsentView.tsx';
export { DevicesScreen, type DevicesScreenProps } from './DevicesScreen.tsx';
export { type DeviceItem, DevicesView, type DevicesViewProps } from './DevicesView.tsx';
export { KeysScreen, type KeysScreenProps } from './KeysScreen.tsx';
export {
  KEY_DAYS,
  type KeyOnce,
  KeysView,
  type KeysViewProps,
  type MemberKey,
  type NewKeyDraft,
} from './KeysView.tsx';
export {
  NotificationSettingsScreen,
  type NotificationSettingsScreenProps,
} from './NotificationSettingsScreen.tsx';
export {
  type NotificationKindItem,
  NotificationSettingsView,
  type NotificationSettingsViewProps,
  type QuietHoursValue,
} from './NotificationSettingsView.tsx';
export {
  NotificationsScreen,
  type NotificationsScreenProps,
  useUnreadCount,
} from './NotificationsScreen.tsx';
export { NotificationsView, type NotificationsViewProps } from './NotificationsView.tsx';
export { PrivacyScreen, type PrivacyScreenProps } from './PrivacyScreen.tsx';
export { type ExportState, PrivacyView, type PrivacyViewProps } from './PrivacyView.tsx';
export type { Asking } from './parts.tsx';
