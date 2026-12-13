// The admin views the prototype's scenes show, by name (prototype/scenes.ts).

export { FU32Questions } from '../../../prototype/0811/fu32d/App.tsx';
export { FU35Save } from '../../../prototype/0811/fu35d/App.tsx';
export { FU38Preview } from '../../../prototype/0811/fu38d/App.tsx';
export { FU43AgentSetup } from '../../../prototype/0811/fu43d/App.tsx';
export { FU47Unavailable } from '../../../prototype/0811/fu47d/App.tsx';
export { StudioComp } from '../../../prototype/studio-comp.tsx';
export { StudioStart } from '../../../prototype/studio-start-view.tsx';
export { StudioStructure } from '../../../prototype/studio-structure.tsx';
export { StudioWork } from '../../../prototype/studio-work-view.tsx';

import {
  type StudioLaterProps,
  StudioLater as StudioLaterView,
  type StudioLoopProps,
  StudioLoop as StudioLoopView,
} from '@buffcore/admin-shell/workbench';
import { createElement, lazy } from 'react';
import {
  type StudioDrawnProps,
  StudioDrawn as StudioDrawnView,
} from '../../../prototype/studio-drawn-view.tsx';

// The generation views' data shapes, for the sample data in prototype/data/generation.ts.
export type {
  ActionRule,
  AlertRow,
  AnalyticsData,
  ApiKey,
  ApprovalRow,
  ApprovalsData,
  ApprovalsSceneProps,
  AssistantAuditLine,
  AssistantChannel,
  AssistantData,
  AssistantPerson,
  AssistantPlan,
  AssistantRead,
  AssistantSceneProps,
  AuditLogRow,
  ConsentRow,
  DeadJobRow,
  DeadJobsSceneProps,
  DeviceRow,
  DialRow,
  DraftDetail,
  FlagDetail,
  ItemQa,
  LanguageCoverage,
  LanguageGaps,
  McpClient,
  MessageRow,
  ModuleGroup,
  NewSecret,
  OverviewService,
  OverviewWeek,
  Passkey,
  PlanStep,
  PlaybookDetail,
  PlaybookRow,
  PrivacyRequestRow,
  Provenance,
  ReportDetail,
  RightsData,
  RightsSceneProps,
  RuleAction,
  RuleField,
  RuleRole,
  RulesData,
  RulesSceneProps,
  RunDetail,
  RunItem,
  RunKind,
  RunRow,
  SceneRailSection,
  ServiceFieldRow,
  ServiceRow,
  StatusViewData,
  StepState,
} from '@buffcore/admin-shell/prototype';
export {
  AccountConsentTab,
  AccountDevicesTab,
  AccountMessagesTab,
  AccountPrivacyTab,
  AccountScene,
  AddPasskeyView,
  AiCallsSwitchedOff,
  AiCallsView,
  AiProfilesView,
  AiUsageView,
  AlertsView,
  AnalyticsView,
  ApiKeysScene,
  ApprovalsScene,
  AppsSwitchAsking,
  AssistantScene,
  AuditLogScene,
  CallDetailView,
  ContentCompareView,
  ContentEditView,
  ContentItemAddingLanguage,
  ContentItemProvenance,
  ContentItemsView,
  ContentItemView,
  ContentSetAddingDrafts,
  ContentSetAsking,
  ContentSetsAddingSet,
  ContentSetsView,
  ContentSetView,
  DeadJobsScene,
  DialsScene,
  DraftScene,
  DraftsView,
  FlagScene,
  ForgotPasswordView,
  KillSwitchesAsking,
  KillSwitchesConsole,
  LanguageGapsView,
  OAuthConsentView,
  OperatorMenuScene,
  OperatorsResetScene,
  OverviewView,
  PlaybooksView,
  PlaybookView,
  ProfileDraftView,
  ProfileHistoryView,
  ProfilePublishAsking,
  ProfileRollBackAsking,
  ProfileScene,
  RailScene,
  RecoverPasskeyView,
  ReplayView,
  ReportScene,
  ReportView,
  RightsScene,
  RulesScene,
  RunAskingCancel,
  RunsStarting,
  RunsView,
  RunView,
  SafetyView,
  ServiceAsking,
  ServicesView,
  ServiceView,
  SetReviewApproving,
  SetReviewSendingBackItem,
  SetReviewView,
  SignInSaying,
  SignInView,
  StatusView,
  SupportView,
  TranslationsView,
  TwoFactorSetupView,
  YourSignInMenuScene,
  YourSignInScene,
} from '@buffcore/admin-shell/prototype';
// The design system's showcase (design/showcase.ts): a view per BuffCore admin component.
export * from '@buffcore/admin-shell/showcase';
export type {
  AddSample,
  AgentAlert,
  AgentMessage,
  AgentRow,
  AuthorSample,
  BoardLane,
  Card,
  DevicesSample,
  DevSample,
  Direction,
  ExtensionsSample,
  ExtItem,
  Issue,
  IssuesSample,
  JourneyRole,
  LaterMoment,
  LaterSample,
  LiveSample,
  LoopMoment,
  LoopSample,
  PlanExtension,
  PlanHistory,
  PlanMilestone,
  ProtoSample,
  ReleaseSample,
  ReleasesSample,
  Revision,
  RoleRow,
  SeriesPoint,
  ServerStatus,
  SetupSample,
  UpgradeSample,
  UsageSample,
  Wait,
  WorkView,
} from '@buffcore/admin-shell/workbench';
export { FeedbackView } from '@buffcore/feedback/admin';
export { PaymentsView } from '@buffcore/payments/admin';
export { WaitlistView } from '@buffcore/waitlist/admin';
export { PrototypePage as StudioLinkPrototype } from '../../../../../packages/admin-shell/src/workbench/studio/loop/PrototypePage.tsx';
export { FU41Release } from '../../../prototype/0811/fu41d/App.tsx';
export { NotesView } from '../NotesScreen.tsx';
export { FlagWithNote } from './flag-scenes.tsx';

/** The studio's loop, told where this product's web app runs (`ape dev` gives the console it). */
const env = (import.meta as { env?: Record<string, string | undefined> }).env;
export const StudioDrawn = (props: StudioDrawnProps) =>
  createElement(StudioDrawnView, {
    ...props,
    appUrl: env?.VITE_APP_URL ?? 'http://127.0.0.1:4302',
  });
export const StudioLoop = (props: StudioLoopProps) =>
  createElement(StudioLoopView, {
    ...props,
    appUrl: env?.VITE_APP_URL ?? 'http://127.0.0.1:4302',
  });

/** The studio's building, running and extensions pages, told where the web app runs. */
export const StudioLater = (props: StudioLaterProps) =>
  createElement(StudioLaterView, {
    ...props,
    appUrl: env?.VITE_APP_URL ?? 'http://127.0.0.1:4302',
  });

export { FU34Details } from '../../../prototype/0811/fu34d/App.tsx';
export { FU36Levels } from '../../../prototype/0811/fu36d/App.tsx';
export { FU39Work } from '../../../prototype/0811/fu39d/App.tsx';
export { FU48Targets } from '../../../prototype/0811/fu48d/App.tsx';
export { StudioPlanning } from '../../../prototype/studio-planning-view.tsx';
// Load isolated views on demand so a scene requests only its own view's code.
export const AutoChoiceScene = lazy(() =>
  import('./AutoChoiceScene.tsx').then((m) => ({ default: m.AutoChoiceScene })),
);
export const DisclosureScene = lazy(() =>
  import('./DisclosureScene.tsx').then((m) => ({ default: m.DisclosureScene })),
);
export const SheetScrollScene = lazy(() =>
  import('./SheetScrollScene.tsx').then((m) => ({ default: m.SheetScrollScene })),
);

import { StudioDesign as StudioDesignView } from '../../../prototype/studio-design-view.tsx';
export const StudioDesign = (props: Parameters<typeof StudioDesignView>[0]) =>
  createElement(StudioDesignView, {
    ...props,
    appUrl: env?.VITE_APP_URL ?? 'http://127.0.0.1:4302',
  });

export { FU33Replies } from '../../../prototype/0811/fu33d/App.tsx';
export { FU37Snapshot } from '../../../prototype/0811/fu37d/App.tsx';
export { FU40Recovery } from '../../../prototype/0811/fu40d/App.tsx';
export { FU42BrandSave } from '../../../prototype/0811/fu42d/App.tsx';
export { FU49Orientation } from '../../../prototype/0811/fu49d/App.tsx';
export { StudioAcpAgents } from '../../../prototype/studio-acp-agents-view.tsx';
export { StudioHostParts } from '../../../prototype/studio-host-parts-view.tsx';
export { StudioPolish } from '../../../prototype/studio-polish-view.tsx';
export { StudioSimple } from '../../../prototype/studio-simple-view.tsx';

export const ApprovalEvidenceScene = lazy(() =>
  import('./ApprovalEvidenceScene.tsx').then((m) => ({ default: m.ApprovalEvidenceScene })),
);

import { PR1Scene } from '../../../prototype/0815/pr1/Scene.tsx';
export const PR1Prototype = (props: Parameters<typeof PR1Scene>[0]) =>
  createElement(PR1Scene, { ...props, appUrl: env?.VITE_APP_URL ?? 'http://127.0.0.1:4302' });

// Draft P1: Content's admin screens, drawn before they are built (prototype/content-p1.ts).
export const ContentP1 = lazy(() =>
  import('../../../prototype/content-p1-view.tsx').then((m) => ({ default: m.ContentP1 })),
);

// Draft P2: Content's public pages, drawn before they are built (prototype/content-p2.ts).
export const ContentP2 = lazy(() =>
  import('../../../prototype/content-p2-view.tsx').then((m) => ({ default: m.ContentP2 })),
);

// Draft P4: Content's site and blog, drawn before they are built (prototype/content-p4.ts).
export const ContentP4 = lazy(() =>
  import('../../../prototype/content-p4-view.tsx').then((m) => ({ default: m.ContentP4 })),
);
// Draft P3: the studio's Content place, drawn before it is built (prototype/content-p3.ts).
export const ContentP3 = lazy(() =>
  import('../../../prototype/content-p3-view.tsx').then((m) => ({ default: m.ContentP3 })),
);

// Draft C1: the community loop's studio pieces, drawn before they are built (prototype/studio-community.ts).
export const StudioCommunity = lazy(() =>
  import('../../../prototype/studio-community-view.tsx').then((m) => ({
    default: m.StudioCommunity,
  })),
);
