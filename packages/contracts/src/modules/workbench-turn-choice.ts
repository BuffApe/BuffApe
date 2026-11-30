import { z } from 'zod';
import { AGENT_IDS, agentEffortSchema, agentModelSchema } from './workbench-agents.ts';

const source = z.enum(['auto', 'fixed', 'default', 'unreported']);
const model = z.strictObject({
  requested: agentModelSchema.nullable(),
  used: agentModelSchema.nullable(),
  source,
});
const effort = z.strictObject({
  requested: agentEffortSchema.nullable(),
  used: agentEffortSchema.nullable(),
  source,
});

/** Selected CLI values or agent-reported task choices, never a provider receipt. */
export const turnChoiceSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9-]+$/)
    .optional(),
  agent: z.enum(AGENT_IDS),
  started: z.boolean(),
  model,
  effort,
  reason: z.string().max(80).optional(),
  /** Per-task reports in reply order; disagreement leaves the summary unreported. */
  reports: z
    .array(
      z.strictObject({
        model: agentModelSchema.optional(),
        effort: agentEffortSchema.optional(),
      }),
    )
    .optional(),
});
export type TurnChoice = z.infer<typeof turnChoiceSchema>;

/** Older messages carry no selection evidence. Do not consult today's settings. */
export function readTurnChoice(message: { turn?: TurnChoice }) {
  return (
    message.turn ?? {
      model: { requested: null, used: null, source: 'unreported' as const },
      effort: { requested: null, used: null, source: 'unreported' as const },
    }
  );
}
