import { approvalHolds, signatureCount } from '@buffcore/contracts/approvals';
import { changeNeedsPrototype, type StudioState } from '@buffcore/contracts/workbench';
import type { Card, WorkChange, WorkView } from '../studio/work/types.ts';
import type { StudioActions } from './actions.ts';

/** The container passes these callbacks to WorkPage; views do not perform network requests. */
export const workCallbacks = (actions: StudioActions) => ({ onMerge: actions.merge });

/** Only an Autopilot wait can be withdrawn; a person's own merge request stays theirs. */
export const withdrawable = (state: StudioState, change: string) =>
  state.work?.merges?.some(
    (entry) => entry.change === change && entry.kind === 'waiting' && entry.automatic,
  ) === true;

/**
 * Only the selected change's latest recorded version can satisfy coding's prerequisite, unless the
 * change's header says it has no screens: then it is ready with no version (the server's coding
 * approval asks the same rule, changeNeedsPrototype).
 */
export function codingPrerequisite(state: StudioState | null, change?: string) {
  if (!change) return { status: 'no-change' } as const;
  const entry = state?.plan?.changes.find((item) => item.id === change);
  // A failed read clears the versions: nothing is ready then, whatever the change declares.
  if (!state?.plan || !entry || !state.versions) return { status: 'unknown' } as const;
  const record = state.versions.find((row) => row.change === change);
  if (record?.approvalRefusal)
    return { status: 'unapproved', reason: record.approvalRefusal } as const;
  if (!changeNeedsPrototype(entry)) return { status: 'ready', noScreens: true } as const;
  const current = record?.versions.at(-1);
  if (!current) return { status: 'missing' } as const;
  const approval = record?.approved?.approval;
  // An empty design is real: a product without design/theme.ts records one.
  if (!current.commit || !current.report || !current.data)
    return { status: 'unknown', version: current.version } as const;
  const bound =
    approval?.kind === 'prototype' &&
    approvalHolds(approval, new Date()) &&
    approval.signatures.every(
      (signature) =>
        signature.commit === current.commit &&
        signature.fingerprint === `${current.report}:${current.data}:${current.design}`,
    );
  const status = record?.approved?.version === current.version && bound ? 'ready' : 'unapproved';
  return { status, version: current.version, ...newer(record, current.version) } as const;
}

export function canBuildChange(
  prerequisite: ReturnType<typeof codingPrerequisite>,
  state?: WorkChange['state'],
) {
  return state !== 'done' && prerequisite.status === 'ready';
}

/** The words for a newer version recorded beside the approval in force; the gate is unchanged. */
function newer(record: NonNullable<StudioState['versions']>[number] | undefined, version: number) {
  const held = record?.approved;
  if (!held || held.version >= version || !approvalHolds(held.approval, new Date())) return {};
  const round = record.pending?.version === version ? record.pending.approval : undefined;
  // Whether each signature ever counts, so a clock behind the signer's does not undercount.
  const count = round && signatureCount(round, new Date(8.64e15));
  return { newer: count && count.needed > 1 ? count : null };
}

/** Git supplies placement only; no check result, running agent or merge permission is inferred. */
export function workView(state: StudioState, actions?: Pick<StudioActions, 'merge'>): WorkView {
  const work = state.work;
  const trees = work?.worktrees ?? [];
  const agents = state.agents.file;
  const rights = state.viewer?.rights;
  const cards = workCards(
    state,
    Boolean(actions?.merge) && (!rights || rights === 'all' || rights.includes('build')),
  );
  const merged = cards.length > 0 && cards.every((card) => card.col === 'done');
  return {
    milestone: state.product.name,
    stage: merged ? 'merged' : 'later',
    lanes: workLanes(state, cards),
    cards,
    waiting:
      merged && !work?.merging && state.runs['post-merge']?.state === 'passed'
        ? [{ kind: 'release', ref: state.product.name, go: 'release', sealed: true }]
        : [],
    coder: agents ? (agents.work.coding ?? agents.default) : '',
    validator: agents ? (agents.work.validation ?? agents.default) : '',
    first: {
      worktrees: trees,
      others: work?.others ?? [],
      clashes: work?.clashes ?? [],
      queue: work?.merging ? { merging: work.merging } : undefined,
    },
  };
}

function workLanes(state: StudioState, cards: readonly Card[]): WorkView['lanes'] {
  const names = [
    ...new Set([
      ...(state.plan?.milestones.map((milestone) => milestone.name) ?? []),
      ...cards.map((card) => card.lane),
    ]),
  ].filter(Boolean);
  if (!names.length) names.push('work');
  return names.map((name) => ({ id: name, label: name === 'work' ? state.product.name : name }));
}

/**
 * A merged change's checks are main's own: the release fact's commit-bound proof. The post-merge
 * run reads `failed` for a missing proof too, so it is never the source; an unknown proof shows nothing.
 */
function mainChecks(state: StudioState): Card['checks'] {
  const proof = state.release?.state;
  return proof === 'passed' || proof === 'running' || proof === 'failed' ? proof : undefined;
}

function workCards(state: StudioState, canMerge: boolean): Card[] {
  const work = state.work;
  const trees = work?.worktrees ?? [];
  const changes = state.plan?.changes ?? [];
  // A change the host was asked about holds its own Merge only; `merging` is the real lock. Once
  // the wait has outlasted the ask (`again`), its Merge is offered again.
  const waits = work?.merges?.filter((merge) => merge.kind === 'waiting');
  const mergedChanges = new Set(
    work?.merges?.filter(({ kind }) => kind === 'merged').map(({ change }) => change),
  );
  const waiting = new Set(waits?.map((merge) => merge.change));
  const again = new Set(waits?.filter((merge) => merge.again).map((merge) => merge.change));
  const ids = [
    ...new Set([...changes.map((change) => change.id), ...trees.map((tree) => tree.change)]),
  ];
  return ids.map((id) => {
    const tree = trees.find((tree) => tree.change === id);
    const change = changes.find((change) => change.id === id);
    const mergedBranch = tree?.merge === 'merged' || mergedChanges.has(id);
    const merged = change?.state === 'merged' || mergedBranch;
    const failed = !merged && state.runs[`change:${id}`]?.state === 'failed';
    return {
      id,
      name: change?.title ?? tree?.branch ?? id,
      lane:
        state.plan?.milestones.find((milestone) => milestone.changes.includes(id))?.name ||
        change?.milestone ||
        'work',
      col: merged
        ? 'done'
        : work?.merging === id || waiting.has(id) || failed
          ? 'checks'
          : tree || change?.state === 'started'
            ? 'building'
            : 'planned',
      ...(mergedBranch ? { mergedBranch: true as const } : {}),
      clash: work?.clashes.some((clash) => clash.a === id || clash.b === id),
      merging: work?.merging === id || waiting.has(id),
      checks: merged ? mainChecks(state) : failed ? 'failed' : undefined,
      canMerge:
        canMerge &&
        !merged &&
        tree?.merge === 'clean' &&
        tree.dirty === 0 &&
        !work?.merging &&
        (!waiting.has(id) || again.has(id)),
      note: tree?.behind && !merged ? { k: 'behind', count: tree.behind } : undefined,
    };
  });
}
