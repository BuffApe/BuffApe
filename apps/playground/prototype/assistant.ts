// Admin › Assistant (items 4 and 5; drawn for the owner's look): the page at each
// stage of the founder's example, from the empty page to a plan approved once and run. Added to
// the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  answer,
  auditDone,
  base,
  channels,
  donePlan,
  people,
  personStoppedPlan,
  plan,
  question,
  readsDone,
  readsWorking,
  refusedStep,
  runningPlan,
  stoppedPlan,
  waitingPlan,
  whenChoices,
} from './data/assistant.ts';

type Scene = SceneInput<{ admin: typeof admin }>;

const scene = (
  key: string,
  title: string,
  props: admin.AssistantSceneProps,
  frame?: 'phone',
): Scene => ({
  key,
  title,
  surface: 'admin',
  view: 'AssistantScene',
  props,
  ...(frame && { frame }),
});

const asked = { ...base, question };
const answered: admin.AssistantSceneProps = {
  ...asked,
  stage: 'answered',
  reads: readsDone,
  channels,
  people,
  found: 14,
  answer,
};
const planned: admin.AssistantSceneProps = { ...answered, stage: 'planned', plan };
const withAudit = (s: admin.AssistantSceneProps['stage'], p: admin.AssistantPlan, n: number) => ({
  ...planned,
  stage: s,
  plan: p,
  audit: auditDone.slice(0, n),
});

export const assistantScenes: Scene[] = [
  scene('assistant-asking-pending', 'Assistant · asking before the first read', {
    ...asked,
    stage: 'asking',
    reads: [],
  }),
  scene('assistant-failed', 'Assistant · the run failed', { ...asked, stage: 'failed', reads: [] }),
  scene('assistant-empty', 'Assistant · first visit: what it can do, and examples', base),
  scene('assistant-asking', 'Assistant · asked; it looks things up, each read named', {
    ...asked,
    stage: 'asking',
    reads: readsWorking,
  }),
  scene(
    'assistant-answer',
    'Assistant · its answer, the ways to reach people and who agreed',
    answered,
  ),
  scene('assistant-plan', 'Assistant · a plan proposed: each step’s who, cost and when', planned),
  scene('assistant-plan-edit', 'Assistant · editing one step before approving', {
    ...planned,
    editing: { stepId: 's2', when: whenChoices[0] ?? 'now', whenChoices },
  }),
  scene('assistant-plan-refused', 'Assistant · a step the AI’s data class refuses, said plainly', {
    ...planned,
    plan: { ...plan, steps: [...plan.steps.slice(0, 2), refusedStep, ...plan.steps.slice(2)] },
  }),
  scene('assistant-running', 'Assistant · approved once and running: done, running, next', {
    ...withAudit('running', runningPlan, 1),
  }),
  scene('assistant-stopped', 'Assistant · stopped at a failure: nothing after it ran', {
    ...withAudit('stopped', stoppedPlan, 1),
  }),
  scene(
    'assistant-waiting',
    'Assistant · an always-human step asks on its own, inside an approved plan',
    {
      ...withAudit('waiting', waitingPlan, 3),
    },
  ),
  scene(
    'assistant-person-stopped',
    'Assistant: stopped by the person before the next step',
    withAudit('stopped', personStoppedPlan, 1),
  ),
  scene('assistant-done', 'Assistant · done: every step in the audit', {
    ...withAudit('done', donePlan, 4),
  }),
  scene('assistant-plan-phone', 'Assistant · the plan at 390 px', planned, 'phone'),
];

export const assistantFlows: Flow[] = [
  {
    key: 'assistant-plan-once',
    title: 'Ask, review a plan, approve it once',
    steps: [
      {
        scene: 'assistant-empty',
        caption: 'First visit: what it can do, and examples to start from.',
      },
      {
        scene: 'assistant-asking',
        caption: 'It looks things up with actions you can reach, each one named.',
      },
      { scene: 'assistant-answer', caption: 'It found 14 people and who agreed to which channel.' },
      {
        scene: 'assistant-plan',
        caption: 'Its answer is a plan: each step says who, what it costs and when.',
      },
      { scene: 'assistant-plan-edit', caption: 'Change a step, or remove it.' },
      { scene: 'assistant-running', caption: 'Approved once, it runs step by step.' },
      { scene: 'assistant-waiting', caption: 'Publishing always asks you on its own.' },
      { scene: 'assistant-done', caption: 'Every step is in the audit.' },
    ],
  },
];
