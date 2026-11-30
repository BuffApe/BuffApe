// The app views the prototype's scenes show, by name (prototype/scenes.ts).
export { SettingsView, SignInView } from '@buffcore/app-shell';
export {
  type AiClient,
  ClientConsentView,
  ClientsView,
  ConsentsView,
  ConsentView,
  DevicesView,
  EnterCodeView,
  ForgotPasswordView,
  GateChoicesView,
  KeysView,
  MaintenanceView,
  type MemberKey,
  NotificationSettingsView,
  NotificationsView,
  PausedView,
  PickerView,
  PrivacyView,
  SetPinView,
  ShowCodeView,
  SignUpView,
  StaffView,
  ThisDeviceView,
  WelcomeView,
} from '@buffcore/app-shell/prototype';
// The design system's showcase (design/showcase.ts): a view per BuffCore app component.
export * from '@buffcore/app-shell/showcase';
export { FeedbackView } from '@buffcore/feedback/app';
export { BillingView } from '@buffcore/payments/app';
export { WaitlistLaunchView, WaitlistStatusView } from '@buffcore/waitlist/app';
export { NoteCardShowcase } from '../../../design/components/NoteCard.showcase.tsx';
export { NotesScene } from '../../../prototype/notes-app.tsx';
export { FirstNoteView } from '../screens/FirstNoteView.tsx';
export { NotesView } from '../screens/NotesView.tsx';
export { ReportOnSettings } from './report-scene.tsx';
export { SignInSaying } from './signin-scene.tsx';
export { ThemeTextShowcase } from './theme-text.tsx';
