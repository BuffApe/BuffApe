// First: the API client makes request IDs with crypto.getRandomValues, which native apps lack.
import 'react-native-get-random-values';

export {
  ClientConsentScreen,
  type ClientConsentScreenProps,
  ClientsScreen,
  type ClientsScreenProps,
  ConsentScreen,
  type ConsentScreenProps,
  ConsentsScreen,
  type ConsentsScreenProps,
  DevicesScreen,
  type DevicesScreenProps,
  KeysScreen,
  type KeysScreenProps,
  NotificationSettingsScreen,
  type NotificationSettingsScreenProps,
  NotificationsScreen,
  type NotificationsScreenProps,
  PrivacyScreen,
  type PrivacyScreenProps,
  useUnreadCount,
} from './account/index.ts';
export { useAccountId, useAccountSwitch, useCan } from './account/scope.tsx';
export { shellCatalog } from './catalog.ts';
/**
 * `@buffcore/app-shell`: the Expo app shell. Providers (language, data, theme and mode),
 * sign-in and sign-out (with forgot password), Settings, "Report a problem" (`useReportProblem`),
 * the maintenance notice, the session token, uncaught error reports, `app_opened`, live
 * sessions (`useLiveSession`), and the account screens (consent, devices, notifications, privacy).
 * Register the themes first with `configureThemes` from `@buffcore/app-shell/themes`.
 */
export {
  type Display,
  type Shell,
  useDisplay,
  useMe,
  useProfile,
  useShell,
  type WelcomeProps,
} from './context.ts';
export type { DeviceProfile, DevicesSettings } from './devices/mode.ts';
export { ChangePinScreen } from './devices/PinFlow.tsx';
export { SetUpDeviceScreen, type SetUpDeviceScreenProps } from './devices/SetUpDevice.tsx';
export { type AppExtension, defineAppExtension } from './extensions.ts';
export type { Fonts } from './fonts.ts';
export { type LiveSessionView, type UseLiveSessionOptions, useLiveSession } from './live.ts';
export { errorText } from './messages.ts';
export { type OpenReport, useReportProblem } from './reports/report-problem.tsx';
export { SettingsScreen, SettingsView, type SettingsViewProps } from './Settings.tsx';
export { SignIn } from './SignIn.tsx';
export { SignInView, type SignInViewProps } from './SignInView.tsx';
export { type AppShellConfig, createAppShell } from './shell.tsx';
export { Loading } from './states.tsx';
export { type Mode, setScale } from './themes.ts';
