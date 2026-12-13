import { z } from 'zod';
import { AGENT_TABLE, type AgentId } from './agent-table.ts';

export type { AgentId } from './agent-table.ts';

/** Every agent in the agent table, in its order. */
export const AGENT_IDS = AGENT_TABLE.map((row) => row.id) as [AgentId, ...AgentId[]];
/** The kinds of work, the drawing's RoleRow ids. */
export const WORK = ['planning', 'design', 'coding', 'tests', 'validation', 'fixes'] as const;
export type Work = (typeof WORK)[number];
export const LEVELS = ['auto', 'guide', 'review', 'lead'] as const;
export type Level = (typeof LEVELS)[number];
/** The one order of autonomy, least to most: the server's rules and every screen use it. */
export const AUTONOMY: readonly Level[] = ['lead', 'guide', 'review', 'auto'];
/** A pending downgrade limits authority immediately; only the committed level can grant more. */
export function limitedLevel(committed: Level, working: Level): Level {
  return AUTONOMY.indexOf(working) < AUTONOMY.indexOf(committed) ? working : committed;
}
/** One inert CLI value, never an option; the end assertion also rejects a trailing newline. */
export const agentModelSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/:-]*(?![\s\S])/);
export const agentEffortSchema = z.enum(['auto', 'low', 'medium', 'high', 'xhigh', 'max']);
export type AgentEffort = z.infer<typeof agentEffortSchema>;
export const agentsFileSchema = z.object({
  default: z.enum(AGENT_IDS),
  work: z.partialRecord(z.enum(WORK), z.enum(AGENT_IDS)).default({}),
  model: z.partialRecord(z.enum(WORK), agentModelSchema).optional(),
  effort: z.partialRecord(z.enum(WORK), agentEffortSchema).optional(),
  level: z.enum(LEVELS).default('guide'),
  /**
   * "Never ask" (Skip permission prompts), at every level: the agent runs with no permission checks
   * but the limits. On unless this is `false`.
   */
  neverAsk: z.boolean().optional(),
  /** A fresh agent's read before Save on the planning steps: on unless this is `false`. */
  review: z.boolean().optional(),
  /**
   * The agents a person added beside the three direct ones; only these run, and one that asks
   * unreliably (the table's `asks`) is added after the warning.
   */
  added: z.array(z.enum(AGENT_IDS)).max(AGENT_IDS.length).optional(),
});
export type AgentsFile = z.infer<typeof agentsFileSchema>;
export const agentAssignmentSchema = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('loop'), agent: z.enum(AGENT_IDS) }),
  z.strictObject({ role: z.enum(WORK), agent: z.enum(AGENT_IDS).nullable() }),
  /** Add, or remove, an agent beside the three direct ones: kept in the file's `added`. */
  z.strictObject({ role: z.literal('added'), agent: z.enum(AGENT_IDS), on: z.boolean() }),
]);
export type AgentAssignment = z.infer<typeof agentAssignmentSchema>;
export const foundAgentSchema = z.object({
  id: z.enum(AGENT_IDS),
  state: z.enum(['ready', 'signin', 'missing', 'soon', 'setup', 'old']),
  version: z.string().optional(),
});
export type FoundAgent = z.infer<typeof foundAgentSchema>;
export interface AgentChoice {
  agent: AgentId;
  model: string;
  effort: AgentEffort;
  /** Why the running agent uses its own default model. */
  notice?: string;
  /** Who the file names for this work (or the default). */
  asked: AgentId;
  /** The asked agent can't run here, so the default took over. */
  tookOver: boolean;
  /** Validation would run on the coder's own agent: the workbench warns. */
  sameAsCoder: boolean;
}
