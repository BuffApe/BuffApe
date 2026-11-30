import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';
import { approvalSchema } from './approvals.ts';

export const AssistantInput = z.object({
  params: z.record(z.string(), z.unknown()).optional(),
  query: z.record(z.string(), z.unknown()).optional(),
  body: z.unknown().optional(),
});
export const AssistantWhen = z.union([
  z.object({ kind: z.literal('now') }),
  z.object({ kind: z.literal('at'), at: z.iso.datetime() }),
]);
export const AssistantDraftStep = z.object({
  actionKey: z.string(),
  input: AssistantInput,
  summary: z.string(),
  when: AssistantWhen,
});
/** The model writes only text and suggestions; reads and refusals are supplied by code. */
export const AssistantOutput = z.object({
  text: z.string(),
  plan: z.object({ title: z.string(), steps: z.array(AssistantDraftStep) }).nullable(),
});
export type AssistantOutput = z.infer<typeof AssistantOutput>;
export const AssistantRead = z.object({
  actionKey: z.string(),
  description: z.string(),
  input: AssistantInput,
  state: z.enum(['done', 'refused']),
  reason: z.string().nullable(),
  /** Discovery results come from the operator's reads, never from generated text. */
  discovery: z.unknown().optional(),
});
export type AssistantRead = z.infer<typeof AssistantRead>;
export const AssistantAnswer = z.object({
  text: z.string(),
  reads: z.array(AssistantRead),
  plan: z
    .object({
      title: z.string(),
      steps: z.array(
        AssistantDraftStep.extend({
          state: z.enum(['proposed', 'refused']),
          refusal: z.object({ field: z.string(), reason: z.literal('bad_input') }).optional(),
          reason: z
            .enum(['unreachable', 'not_action', 'closed', 'carries', 'bad_input'])
            .nullable(),
        }),
      ),
    })
    .nullable(),
});
export type AssistantAnswer = z.infer<typeof AssistantAnswer>;
export const AssistantFailure = z.enum(['asker_gone', 'ai_unavailable']);
/** Optional action metadata: a declared total sending cost for one call, in micro USD. */
export interface AssistantSendCost {
  sendMicroUsd: number;
}
export const AssistantStepField = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(['string', 'number', 'boolean', 'json']),
  long: z.boolean(),
});
export const AssistantPlanStep = AssistantDraftStep.extend({
  id: zId,
  state: z.enum(['proposed', 'not-run', 'running', 'done', 'failed', 'refused', 'waiting']),
  reason: z.string().nullable(),
  refusal: z.object({ field: z.string(), reason: z.string() }).optional(),
  failure: z.enum(['action_failed', 'interrupted', 'fingerprint', 'decision_rejected']).optional(),
  waiting: z.object({ itemId: zId, displayId: z.string() }).optional(),
  /** The held action emitted its successful audit; Go on still belongs to the asker. */
  decided: z.boolean().optional(),
  ranAt: z.iso.datetime().optional(),
  alwaysHuman: z.boolean(),
  recipients: z.array(z.string()).nullable(),
  sendMicro: z.number().nonnegative().nullable(),
  fields: z.array(AssistantStepField).optional(),
});
export type AssistantPlanStep = z.infer<typeof AssistantPlanStep>;
export const AssistantPlan = z.object({
  title: z.string(),
  stage: z.enum(['planned', 'running', 'waiting', 'stopped', 'done']),
  steps: z.array(AssistantPlanStep),
  approval: approvalSchema.nullable(),
  approvalId: zId.nullable(),
  aiMicro: z.number().nonnegative().nullable(),
  stoppedBy: z.object({ id: zId, at: z.iso.datetime() }).optional(),
});
export type AssistantPlan = z.infer<typeof AssistantPlan>;
export const AssistantAsk = z.object({
  id: zId,
  question: z.string(),
  state: z.enum(['asking', 'answered', 'failed']),
  answer: AssistantAnswer.nullable(),
  failure: AssistantFailure.nullable(),
  callId: zId.nullable(),
  createdAt: z.iso.datetime(),
  answeredAt: z.iso.datetime().nullable(),
  plan: AssistantPlan.nullable().optional(),
});
export type AssistantAsk = z.infer<typeof AssistantAsk>;
export const AssistantPurpose = z.object({
  key: z.literal('assistant.ask'),
  receives: z.array(z.string()),
});
export type AssistantPurpose = z.infer<typeof AssistantPurpose>;

const closedBecause =
  'Outside agents are their own assistant and call the offered reads and actions directly.';
export const askAssistant = route({
  method: 'POST',
  path: '/v1/admin/assistant/asks',
  name: 'ask',
  body: z.object({ question: z.string().trim().min(1).max(2000) }),
  response: AssistantAsk,
  closedBecause,
  description:
    'Ask the in-app assistant a question of up to 2000 characters. Queues an operator-scoped read-only agent and returns an ask to poll; never runs a drafted action.',
});
export const getAsk = route({
  method: 'GET',
  path: '/v1/admin/assistant/asks/:askId',
  name: 'get_ask',
  params: z.object({ askId: zId }),
  response: AssistantAsk,
  closedBecause,
  description:
    'Read your own assistant ask by askId, including its state, answer, actual reads and checked plan draft. No other operator can read it.',
});
export const getAssistantPurpose = route({
  method: 'GET',
  path: '/v1/admin/assistant/purpose',
  name: 'get_purpose',
  response: AssistantPurpose,
  closedBecause,
  description:
    'Read the sensitive kinds the in-app assistant’s purpose may receive. The route exists only while the assistant feature is on; without it the console gets 404 and shows no Assistant row.',
});

const planRoute = {
  method: 'POST',
  params: z.object({ askId: zId }),
  response: AssistantAsk,
  closedBecause,
} as const;
export const makePlan = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/plan',
  name: 'make_plan',
  description:
    'Turn your answered ask into an editable plan using its checked draft. No action runs until you approve the plan.',
});
export const editStep = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/steps/:stepId',
  name: 'edit_step',
  params: z.object({ askId: zId, stepId: zId }),
  body: z.object({ input: AssistantInput, when: AssistantWhen }),
  description:
    'Replace one step’s input and time in your unapproved plan. Checks action access, both data gates and its input again.',
});
export const removeStep = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/steps/:stepId/remove',
  name: 'remove_step',
  params: z.object({ askId: zId, stepId: zId }),
  description:
    'Remove a step from your plan before approval. Refused steps must be fixed or removed before the plan can run.',
});
export const approvePlan = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/approve',
  name: 'approve_plan',
  description:
    'Approve your exact plan once and queue its steps as you. Refused steps block approval; always-human steps still wait in Approvals.',
});
export const discardPlan = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/discard',
  name: 'discard_plan',
  description:
    'Discard your unapproved plan and return to the assistant’s answer. An approved plan cannot be discarded or edited.',
});
export const continuePlan = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/continue',
  name: 'continue_plan',
  description:
    'Continue your waiting plan under its original approval after Approvals has run the held action. An open or rejected decision cannot run the remaining steps.',
});
export const stopPlan = route({
  ...planRoute,
  path: '/v1/admin/assistant/asks/:askId/stop',
  name: 'stop_plan',
  description:
    'Stop your approved plan before its next step. An action already running finishes and keeps its outcome; later steps do not run.',
});
