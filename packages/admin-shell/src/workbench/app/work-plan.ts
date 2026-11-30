import { changeNeedsPrototype, type StudioState } from '@buffcore/contracts/workbench';
import { canApprove } from '../studio/loop/protoView.ts';
import type { Card, WorkChange, WorkPlan } from '../studio/work/types.ts';
import { protoView } from './prototype.ts';
import { canBuildChange, codingPrerequisite } from './work.ts';

type Entry = NonNullable<StudioState['plan']>['changes'][number];

/** The roadmap's order decides which unstarted work is next. Git and reviews supply its state. */
export function workPlan(state: StudioState, cards: readonly Card[]): WorkPlan {
  const milestones = new Set(state.plan?.milestones.map(({ name }) => name));
  const entries = new Map(state.plan?.changes.map((change) => [change.id, change]));
  const versions = new Map(state.versions?.map((record) => [record.change, record]));
  const reviews = new Map<string, number>();
  for (const { id, col, mergedBranch } of cards) {
    const entry = entries.get(id);
    const record = versions.get(id);
    const latest = record?.versions.at(-1);
    if (col === 'done' && (mergedBranch || !entry?.completedOnMain)) continue;
    if (
      entry &&
      changeNeedsPrototype(entry) &&
      latest &&
      canApprove(protoView(state, id, { version: latest.version }))
    )
      reviews.set(id, latest.version);
  }
  const done = new Set(
    cards
      .filter(({ id, col }) => entries.has(id) && col === 'done' && !reviews.has(id))
      .map(({ id }) => id),
  );
  const roadmap = new Map(
    state.plan?.milestones.flatMap(({ name, changes }) => changes.map((id) => [id, name] as const)),
  );
  const groups = cards.map((card) => {
    const entry = entries.get(card.id);
    const milestone = roadmap.get(card.id) ?? entry?.milestone ?? '';
    const journey = entry?.journey ?? '';
    milestones.add(milestone);
    return { card, entry, milestone, journey };
  });
  const unfinished = new Set(
    groups
      .filter(({ card }) => card.col !== 'done' || reviews.has(card.id))
      .map(({ milestone }) => milestone),
  );
  const currentMilestone = [...milestones].find((name) => unfinished.has(name));
  const journeys = new Set(state.plan?.journeys.flatMap(({ names }) => names));
  const changes = groups.map(({ card, entry, milestone, journey }) => {
    journeys.add(journey);
    const approvalVersion = reviews.get(card.id);
    const { stopped, finished } = latestTurn(state, card);
    const step = workStep(
      state,
      card,
      entry,
      done,
      approvalVersion !== undefined,
      milestone === currentMilestone,
    );
    const turned =
      stopped && step.state !== 'done' && !card.merging
        ? { state: 'waiting' as const, next: 'stopped' as const }
        : finished && step.state === 'building' && step.next === 'building'
          ? { state: 'finished' as const, next: 'building' as const }
          : step;
    const record = versions.get(card.id);
    const latest = record?.versions.at(-1);
    const markBuilt =
      entry &&
      changeNeedsPrototype(entry) &&
      entry.latestPrototypeOnMain &&
      latest &&
      canBuildChange(codingPrerequisite(state, card.id), step.state)
        ? { version: latest.version, commit: latest.commit }
        : undefined;
    return {
      card,
      milestone,
      journey,
      ...(approvalVersion === undefined ? turned : step),
      stopped: approvalVersion === undefined && turned.next === 'stopped' ? stopped : undefined,
      approvalVersion,
      markBuilt,
    };
  });
  return { changes, milestones: [...milestones], journeys: [...journeys], currentMilestone };
}

function workStep(
  state: StudioState,
  card: Card,
  entry: Entry | undefined,
  done: ReadonlySet<string>,
  review: boolean,
  current: boolean,
): Pick<WorkChange, 'state' | 'next' | 'blockers'> {
  if (review) return { state: 'waiting', next: 'approve' };
  if (card.col === 'done') return { state: 'done', next: card.checks ?? 'merged' };
  const run = state.runs[`change:${card.id}`]?.state;
  if (card.merging) {
    return { state: 'building', next: state.work?.merging === card.id ? 'merging' : 'host' };
  }
  if (card.col === 'building' || card.col === 'checks' || run) {
    return { state: 'building', next: run ?? 'building' };
  }
  const blockers = entry?.dependsOn.filter((id) => !done.has(id)) ?? [];
  if (blockers.length) {
    return current ? { state: 'blocked', blockers } : { state: 'later', next: 'later' };
  }
  return canBuildChange(codingPrerequisite(state, card.id))
    ? { state: 'ready', next: 'ready' }
    : { state: 'blocked', next: 'prototype' };
}

/**
 * A change's latest turn, from the chats' facts: one still running counts for neither (Building
 * is for a running turn); a stopped or failed one waits on the person, a finished one says so.
 */
function latestTurn(state: StudioState, card: Card) {
  const chats = state.chats?.filter((chat) => chat.change === card.id) ?? [];
  if (chats.some((chat) => chat.state === 'running' && chat.turn?.state !== 'ended')) return {};
  const latest = chats
    .filter((chat) => chat.turn?.state === 'ended')
    .sort((a, b) => (b.turn?.endedAt ?? '').localeCompare(a.turn?.endedAt ?? ''))[0];
  const how = latest?.turn?.how;
  if (latest && (how === 'stopped' || how === 'failed'))
    return {
      stopped: {
        how,
        chat: latest.id,
        ...(latest.turn?.reason ? { reason: latest.turn.reason } : {}),
      },
    };
  return { finished: how === 'finished' };
}
