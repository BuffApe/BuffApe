// The loop's pages: the moments a person walks through (a fresh product to a plan changed from the
// prototype) and the sample each draws. The sample is the product's own files and the agent's words,
// so it comes in as data; the words around it come from the catalog.
import type { FoundAgent } from '@buffcore/contracts/workbench';
import type { AgentMessage, PlanExtension, PlanMilestone, StudioProduct } from '../types.ts';

/** The moments the studio's states panel lists for the loop, in order. */
export const LOOP_MOMENTS = [
  'fresh',
  'agents',
  'brief',
  'autopilot',
  'plan',
  'brand',
  'brand-picked',
  'journeys',
  'proto-v1',
  'proto-comment',
  'proto-v2',
  'approved',
  'proto-states',
  'proto-lanes',
  'proto-drift',
  'fs-tablet',
  'fs-overview',
  'fs-change',
] as const;
export type LoopMoment = (typeof LOOP_MOMENTS)[number];

/** An agent found on this computer. */
export interface AgentRow {
  id: string;
  name: string;
  by: string;
  /** Discovery's state, including an installed agent that still needs machine setup. */
  state: FoundAgent['state'];
  /** How it is signed in, when it is. */
  auth?: 'plan' | 'key';
  /** What the person gave it: the default, or coding. */
  job?: 'default' | 'codes';
  /** A setup route the person chose keeps it out of assignment; the state shown stays discovery's. */
  held?: boolean;
}

/** The jobs the default agent can hand to another, and who has each now (an agent's id). */
export interface RoleRow {
  id: 'loop' | 'planning' | 'design' | 'coding' | 'tests' | 'validation' | 'fixes';
  who?: string;
}

export interface BriefQuestion {
  /** The question and the person's answer, as written; no answer yet means a choice is open. */
  question: string;
  answer?: string;
  /** The choice that answers it, when it is one of the loop's. */
  choice?: ChoiceKey;
}

export interface BriefDoc {
  what: string;
  who: readonly { role: string; where?: 'app' | 'console'; note?: string }[];
  kind?: 'B2C' | 'B2B';
  earns?: string;
  must?: readonly string[];
  later?: readonly string[];
  questions: readonly BriefQuestion[];
}

export type ChoiceKey = 'length' | 'm1' | 'first' | 'list';

/** A choice in the loop: its options, what the agent picks, and why. */
export interface ChoiceDef {
  question: string;
  options: readonly { id: string; label: string }[];
  pick: string;
  why: string;
}

export interface Direction {
  id: string;
  name: string;
  /** The applied product's base preset and chosen direction, in display words only. */
  description?: string;
  /** The line the direction would say on its first screen, in its voice. */
  line: string;
  voice: string;
  /** The theme the real app is drawn in to show it. */
  theme: string;
  type: string;
  /** The theme's control radius in px; the step says it in words. None for the product's own. */
  radius?: number;
  colors: readonly { name: string; value: string }[];
}

export interface JourneyDef {
  id: string;
  name: string;
  steps: readonly string[];
  /** What it does to the data, in a line. */
  data: string;
  /** Present on a saved plan journey; prototype-only journeys keep their player. */
  file?: string;
  truncated?: boolean;
  base?: string;
  alternate?: readonly string[];
  failure?: readonly string[];
  branches?: readonly string[];
  end?: string;
}

export interface JourneyRole {
  role: string;
  /** Where its screens are: the app people use or the console the team uses. */
  where: 'app' | 'console';
  journeys: readonly JourneyDef[];
}

/** One lane of the prototype once building has started. */
export interface Lane {
  id: string;
  name: string;
  branch: string;
  /** What changes on top of Main. */
  screens: string;
  behind?: readonly { id: string; what: string }[];
  behindCount?: number;
  since?: string;
  agent: string;
  phase: 'prototype' | 'building' | 'checks';
}

export interface ProtoSample {
  consoleRead?: { pending: boolean; failure?: 'timeout' | 'failed' | 'refused' };
  /** The project's console server; absent for same-origin synthetic scenes. */
  consoleUrl?: string;
  change: { id: string; name: string; branch: string };
  /** What the prototype's apps draw: the app's own scene pages (keys of the playground's scenes). */
  scenes: {
    app: string;
    empty: string;
    loading: string;
    error: string;
    console: string;
    tablet: string;
  };
  /** The app's scene for each step of the first journey, in order: what the phone shows as it plays. */
  stepScenes: readonly string[];
  /** The app's other screens, for the overview: scene key and the name it goes by. */
  others: readonly { scene: string; label: string }[];
  versions: readonly { v: string; commit: string; why: string }[];
  approved: {
    by: string;
    at: string;
    commit: string;
    fingerprint: string;
    file: string;
    agent?: string;
    forYou?: boolean;
  };
  comment: { component: string; screen: string; text: string };
  lanes: readonly Lane[];
  /** What Main holds: changes merged, and how many of them are live. */
  merged: { count: number; live: number };
  /** Where each part of the console comes from. */
  parts: readonly { name: string; from: 'product' | 'buffcore' | 'extension' }[];
  diffs: { screens: string; data: string; design: string };
  record: string;
  data: readonly { entity: string; fields: string; rows: readonly string[]; added?: string }[];
}

export interface FsMark {
  n: number;
  kind: 'area' | 'select' | 'draw';
  where: string;
  device: 'phone' | 'tablet' | 'desktop';
  note: string;
  /** Where it sits on the screen, as percentages of its width and height; an area has a size. */
  at: { x: number; y: number; w?: number; h?: number };
}

export interface FsSample {
  marks: readonly FsMark[];
  text: string;
  plan: { id: string; title: string; steps: readonly string[]; touches: readonly string[] };
}

/** Everything a loop page draws, for one sample product. */
export interface LoopSample {
  contained?: boolean;
  product: StudioProduct;
  person: string;
  agents: readonly AgentRow[];
  roles: readonly RoleRow[];
  brief: BriefDoc;
  choices: Record<ChoiceKey, ChoiceDef>;
  milestones: readonly PlanMilestone[];
  extensions: readonly PlanExtension[];
  directions: readonly Direction[];
  /** The brand direction the agent picks on Auto, and its reason. */
  brandPick: { id: string; why: string };
  journeys: readonly JourneyRole[];
  proto: ProtoSample;
  fs: FsSample;
  /** The agent's panel for each moment. */
  talk: Record<LoopMoment, readonly AgentMessage[]>;
}
