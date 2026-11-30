/**
 * `@buffcore/app-shell/prototype`: the app's prototype scene page (`/_scene`), for development
 * only. The product's `src/app/_scene.tsx` loads it behind `__DEV__` (PROTOTYPE.md):
 *
 * ```tsx
 * export default __DEV__ ? require('../prototype/scene.tsx').SceneRoute : () => <Redirect href="/" />;
 * ```
 *
 * It also exports the account and devices views (v0.5), and forgot password, "Report a problem"
 * and the maintenance and paused notices (v0.6), for the product's scenes; the shell shows them.
 * Sign-up with Apple and Google (E2) is a prototype: its views, not yet wired.
 */
export * from '../account/index.ts';
export * from '../devices/index.ts';
export { MaintenanceView, type MaintenanceViewProps } from '../notices/MaintenanceView.tsx';
export { PausedView, type PausedViewProps } from '../notices/PausedView.tsx';
export { StaffView, type StaffViewProps } from '../notices/StaffView.tsx';
export {
  type ForgotPasswordError,
  ForgotPasswordView,
  type ForgotPasswordViewProps,
} from '../password/ForgotPasswordView.tsx';
export {
  ReportProblemSheet,
  type ReportProblemSheetProps,
} from '../reports/ReportProblemSheet.tsx';
export { SettingsView, type SettingsViewProps } from '../Settings.tsx';
export { SignInView, type SignInViewProps } from '../SignInView.tsx';
export {
  ProviderButtons,
  type ProviderButtonsProps,
  type SignInProvider,
} from '../signup/ProviderButtons.tsx';
export { type SignUpError, SignUpView, type SignUpViewProps } from '../signup/SignUpView.tsx';
export { PrototypeHome, PrototypeHomeRoute } from './home.tsx';
export { applyStep, journeyLook, replayJourney } from './home-journey.ts';
export type {
  PrototypeControls,
  PrototypeHomeProps,
  PrototypeHomeRouteProps,
  PrototypeHomeState,
  PrototypeJourney,
  PrototypeLook,
  PrototypePage,
  PrototypePlay,
  PrototypePreviewData,
  PrototypeStep,
} from './home-types.ts';
export { createScene, type SceneOptions, type SceneProps } from './scene.tsx';
