// The studio's shared types: what the frame takes and what every page of the loop (and, later,
// of the product's places) hands it. Views are props in, UI out; the playground's scenes give the
// props. Keep the frame's props stable: pages drawn on it by other slices depend on them.
import type { PlanExtensionKind } from '@buffcore/contracts/workbench';
import type { ReactNode } from 'react';
import type { LanguageChoice } from '../../components/language-options.ts';

/** How involved the person is: the top bar's "You're on" (WORKBENCH.md). */
export type Level = 'auto' | 'guide' | 'review' | 'lead';
export const LEVELS: readonly Level[] = ['auto', 'guide', 'review', 'lead'];

/** The loop's stages, in order: the rail's steps until the first build starts. */
export type LoopStage =
  | 'brief'
  | 'plan'
  | 'brand'
  | 'journeys'
  | 'structure'
  | 'prototype'
  | 'build'
  | 'release'
  | 'live';
export const LOOP_STAGES: readonly LoopStage[] = [
  'brief',
  'plan',
  'brand',
  'journeys',
  'structure',
  'prototype',
  'build',
  'release',
  'live',
];

/** The stages whose approval is always the person's: they carry a seal. */
export const SEALED_STAGES: readonly LoopStage[] = ['brand', 'prototype', 'release'];

/** Every page the rail reaches. The loop's stages and the product's places share their ids. */
export type StudioPage =
  | LoopStage
  | 'work'
  | 'issues'
  | 'extensions'
  | 'content'
  | 'setup'
  | 'agents'
  | 'devices'
  | 'dev'
  | 'extension';

/** What a place's rail row says beside its name: a count of what waits, or a version. */
export interface RailMark {
  count?: number;
  /** The count needs attention now (an incident), not only a decision. */
  hot?: boolean;
  meta?: string;
}

/**
 * The rail's two forms: the loop's stages until the first build starts, then the product's places
 * (Work, Issues, Plan, Prototype, Releases, Live, Extensions, Setup, and Brief, Brand, Journeys and Structure
 * under Foundations).
 */
export type StudioRail =
  | { form: 'loop'; stage: LoopStage }
  | { form: 'places'; marks?: Partial<Record<StudioPage, RailMark>> };

/** The rail's foot: the default agent and who else works. */
export interface AgentCard {
  name: string;
  /** "Codex codes, Claude Code validates" as plain words, set by the person's own settings. */
  line: string;
  busy?: boolean;
}

export interface StudioProduct {
  name: string;
  /** The branch the person is looking at. */
  branch: string;
  /** Where the work runs, when a host names it; on a person's own computer, none: "This computer". */
  machine?: string;
  /** The host's own launcher starts the agent's turns and applies their limits. */
  hostLaunched?: boolean;
  agent: AgentCard;
}

export interface AgentMessage {
  from: 'you' | 'agent' | 'system';
  text: string;
  /** The message asks for something only the person may approve. */
  sealed?: boolean;
  /** A concern the agent raises. */
  warn?: boolean;
  /** The agent is still working on it. */
  busy?: boolean;
}

/** The agent's panel on the right: the person's own CLI and plan, talking about the page open. */
export interface StudioAgentPanel {
  /** A host's viewer may read a sealed request without being able to approve it. */
  canApprove?: boolean;
  /** A shared or named approval uses its rule line instead of the single-person badge. */
  approvalByRule?: boolean;
  attachments?: readonly StudioAttachment[];
  attachmentError?: 'tooMany' | 'notImage';
  /** Why the files waiting to send were refused, in the server's own words. */
  attachmentMessage?: string;
  name: string;
  /** Where it runs, as the sentence "on {where}" takes it; none: this computer. */
  where?: string;
  /** The page the conversation is about, in words: "Brief", "Prototype · C-003 v1". */
  about: string;
  messages: readonly AgentMessage[];
  /** A line under the box when the default is paused or the person can't write. */
  note?: string;
  /** A turn of this chat is running: Send waits, and the draft stays in the box. */
  running?: boolean;
}

/** How the frame lays out: the rail's width and where the agent sits. Measured when not given. */
export type FrameLayout = 'wide' | 'mid' | 'narrow';

export interface StudioAttachment {
  id: string;
  kind: 'image' | 'voice' | 'file';
  name: string;
  src?: string;
}

export interface StudioFrameProps {
  onProject?: () => void;
  onHelp?: () => void;
  /** A host's reviewer only sees the prototype and its comment tools. */
  reviewer?: string;
  /** Pick files, or take the ones dropped on the composer (a planning chat's plan/sources/). */
  onAttach?: (dropped?: DataTransfer) => void;
  onRemoveAttachment?: (id: string) => void;
  product: StudioProduct;
  level: Level;
  onLevel?: (level: Level) => void;
  rail: StudioRail;
  /** Restricts navigation to pages the served studio implements. Scenes may show every place. */
  places?: readonly StudioPage[];
  /** The page open: the rail shows it as current. */
  page: StudioPage;
  onGo?: (page: StudioPage) => void;
  /** The real mode the page is drawn in; the control shows it. */
  dark: boolean;
  onDark?: () => void;
  agent: StudioAgentPanel;
  onSend?: (text: string) => void;
  /** The agent's panel is open (wide and mid layouts). Default: open. */
  panelOpen?: boolean;
  /** A drawn-only panel candidate; the served container never supplies one. */
  panelPreview?: ReactNode;
  onPanel?: () => void;
  /** Forces a layout (a scene or a test); otherwise the frame measures its own width. */
  layout?: FrameLayout;
  /**
   * Where the product's web app runs: the real app inside a page is drawn from it (a scene of the
   * app at `<appUrl>/_scene`). A page never reads the environment; without it, the place is empty.
   */
  appUrl?: string;
  /** Replaces the page: a full-screen view that covers the frame. */
  cover?: boolean;
  /** Opens the settings sheet at first (a scene or a test); otherwise it opens from the gear. */
  settingsOpen?: boolean;
  /** The settings sheet's language select; left out when not given. */
  language?: LanguageChoice;
  children: ReactNode;
}

/** A change in the plan: a file in `plan/changes/` with what it depends on and what it touches. */
export interface PlanChange {
  id: string;
  name: string;
  touches: readonly string[];
  /** Extensions it uses, by id. */
  uses?: readonly string[];
  after?: readonly string[];
  /** The change is about money: a seal, and the approval is the person's. */
  money?: boolean;
  /** Where it came from when it isn't the plan's own ("From the prototype"). */
  origin?: string;
  /** What git says of it: merged on main, started on its branch, or planned. */
  state?: 'planned' | 'started' | 'merged';
}

export interface PlanMilestone {
  id: string;
  name: string;
  changes: readonly PlanChange[];
  /** What is true when the milestone is done: a line under it. */
  done?: string;
}

/** An extension in the plan or the library. */
export interface PlanExtension {
  id: string;
  name: string;
  /** Who publishes it; a line of the product's own plan has none. */
  by?: string;
  why: string;
  /** The plan's answer for it (`plan/extensions.md`): use, improve, build to share, request, product only. */
  kind?: PlanExtensionKind;
  /** What building it to share costs beyond building it inside the product, in words. */
  extra?: string;
  /** A price in words, or none: free. */
  price?: string;
  picked?: 'agent' | 'you';
}
