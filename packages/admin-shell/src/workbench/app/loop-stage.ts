// Where the loop stands: the first unfinished step in the files, and the rail's step while a turn runs.
import { brandApprovalBody, type PlanFacts, type StudioState } from '@buffcore/contracts/workbench';
import { stepState } from '../studio/loop/step-state.ts';
import { LOOP_STAGES, type LoopStage } from '../studio/types.ts';

/** The brand direction approved (from its signature), or else the one picked on the page. */
export function brandDirection(state: StudioState, picked?: string): string | undefined {
  const fingerprint = state.plan?.brand?.signatures[0]?.fingerprint;
  const key = fingerprint === undefined ? picked : /^([^:]+):[a-f0-9]{64}$/.exec(fingerprint)?.[1];
  const direction = brandApprovalBody.shape.direction.safeParse(key);
  return direction.success ? direction.data : undefined;
}

function briefDone(brief: PlanFacts['brief']): boolean {
  const sections = Object.values(brief?.sections ?? {});
  const headings = Object.keys(brief?.sections ?? {}).map((heading) => heading.toLowerCase());
  return (
    !!brief?.kind &&
    ['the idea', 'who it is for', 'how it earns', 'must do'].every((heading) =>
      headings.includes(heading),
    ) &&
    sections.every((answer) => !!answer.trim())
  );
}

/** The first unfinished step in the files. */
export function loopStage(state: StudioState): LoopStage {
  const plan = state.plan;
  if (!plan || !briefDone(plan.brief)) return 'brief';
  if (!plan.milestones.length || !plan.changes.length) return 'plan';
  if (!plan.brand || !brandDirection(state)) return 'brand';
  if (!plan.journeys.some((role) => role.names.length)) return 'journeys';
  if (
    !stepState(
      'structure',
      plan.unsaved,
      undefined,
      !!plan.structure?.rows.length && !plan.structure.problem,
    ).saved
  )
    return 'structure';
  return 'prototype';
}

/** A step waits while any of its loop chats runs, or while every one of them has failed. */
export function stepWaiting(state: StudioState, step: string): boolean {
  const chats = state.chats?.filter((chat) => chat.title === step && !chat.change) ?? [];
  // Chats carry no time here, so a step with any chat that ended well counts as done: a failed
  // turn waits until a turn on the step ends well, and no step is left waiting for good.
  return (
    chats.some((chat) => chat.state === 'running') ||
    (chats.length > 0 && chats.every((chat) => chat.state === 'failed'))
  );
}

const PLANNING: readonly string[] = ['brief', 'plan', 'journeys', 'structure'];

/** A planning step whose chat still has the agent's questions waits on the person: not done. */
export function stepAsking(state: StudioState, step: string): boolean {
  if (!PLANNING.includes(step)) return false;
  return !!state.chats?.some((chat) => !chat.change && !!chat.openQuestions && chat.page === step);
}

/** Running, stopped and failed loop turns, and open questions, keep their step current. */
export function railStage(state: StudioState): LoopStage {
  const stage = loopStage(state);
  return (
    LOOP_STAGES.find(
      (step) => step === stage || stepWaiting(state, step) || stepAsking(state, step),
    ) ?? stage
  );
}
