/**
 * `@buffcore/admin-shell/prototype`: the prototype viewer (`/prototype`) and the admin's scene pages
 * (`/_scene`), for the admin's development server and a version's static export only. Import it
 * behind `import.meta.env.DEV`, so production builds leave it out (PROTOTYPE.md), on the pages
 * `isPrototypePage` (from `@buffcore/admin-shell`) names:
 *
 * ```tsx
 * if (import.meta.env.DEV && isPrototypePage(location.pathname)) {
 *   void import('./prototype.tsx').then(({ Prototype }) => root.render(<Prototype />));
 * }
 * ```
 *
 * It also exports views for scenes: BuffCore's own Content (with generation runs and provenance),
 * Kill switches, Services, AI views and an account's v0.5 tabs (for the playground's scenes), set review (with the QA report),
 * Safety, Support, AI drafts, Alerts and the Overview (v0.6), Status, the `apps` switch, Dials,
 * Playbooks, Analytics, Translations, API keys and the consent page (v0.6), forgot password in
 * sign-in, People's safe actions on an account and a profile (v0.6), who can do what in an account
 * (W9), Approvals, Rules, Failed jobs and the audit log's requester
 * (E5, a prototype until approved), Status with modules' lines, the operator alerts and the
 * grouped rail (v0.7.3, a prototype until approved), passkeys for operators (signing in, losing them,
 * Your sign-in, an Owner's reset; a prototype until approved), and
 * `DeviceFrame`, for a product's console scenes that show its app.
 */
export { DeviceFrame, type DeviceFrameProps } from '../components/DeviceFrame.tsx';
export * from '../screens/admin/api-keys/scenes.tsx';
export * from '../screens/admin/services/scenes.tsx';
export * from '../screens/ai/scenes.tsx';
export * from '../screens/analytics/scenes.tsx';
export * from '../screens/approvals/scenes.tsx';
export * from '../screens/assistant/scenes.tsx';
export * from '../screens/audit/scenes.tsx';
export * from '../screens/automation/scenes.tsx';
export type * from '../screens/content/generation-types.ts';
export * from '../screens/content/scenes.tsx';
export * from '../screens/inbox/queue-scenes.tsx';
export type { SetReviewViewProps } from '../screens/inbox/SetReviewView.tsx';
export * from '../screens/inbox/scenes.tsx';
export * from '../screens/jobs/scenes.tsx';
export * from '../screens/operators/scenes.tsx';
export * from '../screens/ops/scenes.tsx';
export * from '../screens/overview/scenes.tsx';
export * from '../screens/people/action-scenes.tsx';
export * from '../screens/people/tabs/scenes.tsx';
export * from '../screens/rights/scenes.tsx';
export * from '../screens/rules/scenes.tsx';
export {
  ForgotPasswordView,
  type ForgotPasswordViewProps,
  type ResetError,
} from '../screens/sign-in/ForgotPasswordView.tsx';
export { SignInView, type SignInViewProps } from '../screens/sign-in/SignInView.tsx';
export {
  TwoFactorSetupView,
  type TwoFactorSetupViewProps,
} from '../screens/sign-in/TwoFactorSetupView.tsx';
export * from '../screens/your-sign-in/scenes.tsx';
export * from '../shell/scenes.tsx';
export { createPrototype, type PrototypeOptions, prototypeCatalog } from './create.tsx';
export type { Frame, PrototypeFlow, PrototypeScene, PrototypeScenes } from './model.ts';
export { VIEWER_MARKER } from './viewer.tsx';
