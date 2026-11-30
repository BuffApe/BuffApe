// What the prototype page shows at each of its moments: the version, whether a comment is being
// made or two versions compared, which app, which data state, which lane.

import type { RuleSignatures } from './ApprovalSignatures.tsx';
import type { LoopMoment } from './types.ts';
import type { DesignResult } from './useDesignApproval.ts';
import type { RecordResult } from './usePrototypeRecord.ts';

export type DataState = 'full' | 'empty' | 'loading' | 'error';

export interface ProtoView {
  needsRight?: 'approve';
  record?: RecordResult;
  approvalResult?: DesignResult;
  approvalWhy?: string;
  marks?: boolean;
  reviewOnly?: boolean;
  signatures?: RuleSignatures;
  version: string;
  approved?: boolean;
  approvedVersion?: string;
  /** The selected version is the newest saved one, the only one that can replace an approval. */
  newest?: boolean;
  /** The newest saved version, so an older one can say where the newest is. */
  latest?: string;
  /** The newest version's signatures still missing, while `approvedVersion` stays approved; `closed` once the rule's window ended. */
  waiting?: { version: string; count: number; closed?: boolean };
  /** Real records can have any number of drafts, or none yet. */
  live?: boolean;
  pair?: [string, string];
  /** Comment mode is on, with a comment pinned on a component. */
  comment?: boolean;
  /** Draft v2 beside v1. */
  compare?: boolean;
  focus: 'both' | 'patient' | 'console';
  data: DataState;
  /** A lane of a change being built, once building has started; none shows the change's own versions. */
  lane?: string;
  /** The journey step playing, from 0. */
  step: number;
  journey?: string;
  playing?: boolean;
  device?: 'mobile' | 'tablet' | 'desktop';
  orientation?: 'portrait' | 'landscape';
  /** The prototype's second look: the full sample and the chosen state side by side. */
  states?: boolean;
}

/** Approve shows for an unapproved version, once none is approved or when it is the newest (and its round's window is open). */
export const canApprove = (view: ProtoView): boolean =>
  !view.reviewOnly &&
  !view.approved &&
  (!view.approvedVersion || (!!view.newest && !view.waiting?.closed));

export const PROTO_VIEWS: Partial<Record<LoopMoment, ProtoView>> = {
  'proto-v1': { version: 'v1', focus: 'both', data: 'full', step: 3 },
  'proto-comment': { version: 'v1', focus: 'patient', data: 'full', step: 4, comment: true },
  'proto-v2': { version: 'v2', focus: 'patient', data: 'full', step: 4, compare: true },
  approved: { version: 'v2', approved: true, focus: 'both', data: 'full', step: 4 },
  'proto-states': {
    version: 'v2',
    approved: true,
    focus: 'patient',
    data: 'empty',
    step: 1,
    states: true,
  },
  'proto-lanes': {
    version: 'v2',
    approved: true,
    focus: 'console',
    data: 'full',
    step: 0,
    lane: 'C-011',
  },
  'proto-drift': {
    version: 'v2',
    approved: true,
    focus: 'patient',
    data: 'full',
    step: 2,
    lane: 'C-006',
  },
};
