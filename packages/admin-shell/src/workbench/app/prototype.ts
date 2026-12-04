import { ruleDeadline, signaturesMissing } from '@buffcore/contracts/approvals';
import type { PrototypeSceneMetadata, StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import type { PrototypeSample } from '../studio/loop/PrototypePage.tsx';
import type { ProtoView } from '../studio/loop/protoView.ts';
import { agentName, agentT, workingAgent } from './agents.ts';
import { choiceForViewer, missingApproval } from './choice-person.ts';
import { journeysProps } from './loop.ts';

export interface PrototypeUi {
  version?: number;
  t?: T;
  compare?: boolean;
  pair?: [string, string];
  comment?: boolean;
  screen?: string;
  step?: number;
  journey?: string;
  playing?: boolean;
  data?: ProtoView['data'];
  device?: ProtoView['device'];
  orientation?: ProtoView['orientation'];
  focus?: ProtoView['focus'];
}
export interface PrototypeComment {
  text: string;
  screen: string;
  step: number;
  area: { x: number; y: number; w: number; h: number };
}

/** Keep the canvas context in the one message sent to the design agent. */
export function commentMessage(comment: PrototypeComment, t: T, locale: string): string {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return t('studio.loop.proto.commentMessage', {
    screen: JSON.stringify(comment.screen),
    step: number.format(comment.step),
    area: Object.entries(comment.area)
      .map(([key, value]) => `${key}=${number.format(value)}`)
      .join(', '),
    text: comment.text,
  });
}

/** Select the change whose branch is open, then the first unfinished change. */
export function openPrototype(state: StudioState): string {
  // Keep selection in sync with prototypeChange in packages/cli/src/commands/ui/studio-state.ts.
  const changes = state.plan?.changes ?? [];
  const last = state.work?.autopilot?.findLast((choice) => choice.step === 'prototype');
  return (
    changes.find((change) => !!state.product.branch && change.branch === state.product.branch)
      ?.id ??
    last?.change ??
    changes.find((change) => change.state !== 'merged')?.id ??
    state.versions?.[0]?.change ??
    ''
  );
}

export function protoView(state: StudioState, change: string, ui: PrototypeUi): ProtoView {
  const record = state.versions?.find((entry) => entry.change === change);
  const saved = state.work?.autopilot?.findLast(
    (choice) => choice.step === 'prototype' && choice.change === change,
  );
  const chosen =
    record?.versions.find((entry) => entry.version === (ui.version ?? saved?.version)) ??
    record?.versions.at(-1);
  return {
    needsRight: missingApproval(state.viewer, 'approve:prototype'),
    approvalWhy: record?.approvalRefusal,
    version: chosen ? `v${chosen.version}` : '',
    approved: !!chosen && record?.approved?.version === chosen.version,
    approvedVersion: record?.approved ? `v${record.approved.version}` : undefined,
    newest: !!chosen && chosen.version === record?.versions.at(-1)?.version,
    latest: record?.versions.length ? `v${record.versions.at(-1)?.version}` : undefined,
    waiting: waitingRound(record),
    compare: ui.compare,
    pair: ui.pair,
    comment: ui.comment,
    focus: ui.focus ?? (ui.comment ? 'patient' : 'both'),
    journey: ui.journey,
    device: ui.device,
    orientation: ui.orientation ?? 'portrait',
    playing: ui.playing,
    data: ui.data ?? 'full',
    step: ui.step ?? 0,
    live: true,
    lane: state.work?.worktrees.some(
      (tree) => tree.change === change && tree.behind > 0 && tree.merge !== 'merged',
    )
      ? change
      : undefined,
  };
}

/** The newest version's partial signatures, beside an approval that stays in force meanwhile. */
function waitingRound(record?: NonNullable<StudioState['versions']>[number]) {
  const pending = record?.pending;
  if (!pending || !record.approved || pending.version !== record.versions.at(-1)?.version)
    return undefined;
  // Whether each signature ever counts, so a clock behind the signer's does not undercount.
  const count = signaturesMissing(pending.approval, new Date(8.64e15));
  const rule = pending.approval.rule;
  // Once the rule's window closes no signature can be added: the round can no longer complete.
  const closed = !!rule && Date.now() > ruleDeadline(rule);
  return count > 0
    ? { version: `v${pending.version}`, count, ...(closed ? { closed } : {}) }
    : undefined;
}

function comparison(state: StudioState, change: string, pair?: [string, string], t: T = agentT) {
  const runs = Object.entries(state.runs).filter(([id]) => id.startsWith(`compare:${change}:`));
  const output = pair
    ? state.runs[`compare:${change}:${pair[0].slice(1)}:${pair[1].slice(1)}`]?.output
    : runs.at(-1)?.[1].output;
  try {
    const result = JSON.parse(output ?? '{}');
    if (result.ok !== true) return { screens: output ?? '', data: '', design: '' };
    return {
      screens: t('studio.loop.proto.screenChanges', {
        added: result.scenes.added.join(', ') || t('studio.loop.proto.none'),
        removed: result.scenes.removed.join(', ') || t('studio.loop.proto.none'),
      }),
      data:
        result.changes
          .map(
            (entry: {
              change: string;
              record: string;
              field?: string;
              from?: string;
              to?: string;
            }) =>
              t('studio.loop.proto.dataChange', {
                kind: t(`studio.loop.proto.diffKind.${entry.change}`),
                name: [entry.record, entry.field].filter(Boolean).join('.'),
                before: entry.from ?? '',
                after: entry.to ?? '',
              }),
          )
          .join('\n') || t('studio.loop.proto.unchanged'),
      design: result.design.changed
        ? t('studio.loop.proto.designChanged', {
            before: result.design.before,
            after: result.design.after,
          })
        : t('studio.loop.proto.unchanged'),
    };
  } catch {
    return { screens: output ?? '', data: '', design: '' };
  }
}

const EMPTY_SCENES = { empty: '', loading: '', error: '', console: '', tablet: '' };

/** Empty fields stay empty; the served page never borrows the playground's sample product. */
export function protoSample(
  state: StudioState,
  change: string,
  ui: PrototypeUi = {},
  listed: readonly PrototypeSceneMetadata[] = [],
): PrototypeSample {
  // The comp's scenes (`comp/`) are the look's proof, never an app screen to open or list.
  const scenes = listed.filter((scene) => !scene.key.startsWith('comp/'));
  const record = state.versions?.find((entry) => entry.change === change);
  const plan = state.plan?.changes.find((entry) => entry.id === change);
  const saved = state.work?.autopilot?.findLast(
    (choice) => choice.step === 'prototype' && choice.change === change,
  );
  const choice = { question: '', options: [], pick: '', why: '' };
  return {
    product: {
      ...state.product,
      agent: {
        name: agentName(workingAgent(state, 'design')),
        line: '',
      },
    },
    choices: { length: choice, m1: choice, first: choice, list: choice },
    journeys: prototypeJourneys(state),
    proto: {
      change: { id: change, name: plan?.title ?? '', branch: plan?.branch ?? state.product.branch },
      scenes: {
        ...EMPTY_SCENES,
        app:
          ui.screen ?? saved?.screen ?? scenes.find((scene) => scene.surface === 'app')?.key ?? '',
        console: scenes.find((scene) => scene.surface === 'admin')?.key ?? '',
      },
      consoleUrl: state.stack.admin,
      stepScenes: [],
      others: scenes
        .filter((scene) => scene.surface === 'app')
        .map((scene) => ({ scene: scene.key, label: scene.title })),
      consoleOthers: scenes
        .filter((scene) => scene.surface === 'admin')
        .map((scene) => ({ scene: scene.key, label: scene.title })),
      versions: (record?.versions ?? []).map(versionProps),
      approved: prototypeApproval(state, change),
      comment: { component: '', screen: ui.screen ?? '', text: '' },
      lanes: prototypeLanes(state, change, ui.t ?? agentT),
      merged: { count: 0, live: 0 },
      parts: [],
      diffs: comparison(state, change, ui.pair, ui.t),
      record: '',
      data: [],
    },
  };
}

function prototypeJourneys(state: StudioState) {
  return journeysProps(state)
    .journeys.filter((role) => role.where === 'app' || role.where === 'console')
    .map((role) => ({ ...role, where: role.where as 'app' | 'console' }));
}

function versionProps(version: NonNullable<StudioState['versions']>[number]['versions'][number]) {
  return { v: `v${version.version}`, commit: version.commit, why: version.why };
}

function prototypeApproval(state: StudioState, change: string) {
  const signature = state.versions?.find((entry) => entry.change === change)?.approved?.approval
    .signatures[0];
  return {
    by: signature?.by ?? '',
    ...(signature?.agent
      ? { agent: signature.agent, forYou: choiceForViewer(signature.by, state.viewer) }
      : {}),
    ...(signature?.ai ? { ai: signature.ai } : {}),
    at: signature?.at ?? '',
    commit: signature?.commit ?? '',
    fingerprint: signature?.fingerprint ?? '',
    file: `prototype/versions/${change}.json`,
  };
}

/** Git supplies a count, not invented names for the commits on main. */
function prototypeLanes(state: StudioState, change: string, t: T) {
  const tree = state.work?.worktrees.find(
    (tree) => tree.change === change && tree.behind > 0 && tree.merge !== 'merged',
  );
  if (!tree) return [];
  const plan = state.plan?.changes.find((entry) => entry.id === change);
  return [
    {
      id: change,
      name: plan?.title ?? change,
      branch: tree.branch,
      screens: plan?.touches.join(', ') ?? '',
      agent: agentName(workingAgent(state, 'coding')),
      phase: 'building' as const,
      behindCount: tree.behind,
      behind: [{ id: 'main', what: t('studio.loop.lane.behindCommits', { count: tree.behind }) }],
    },
  ];
}
