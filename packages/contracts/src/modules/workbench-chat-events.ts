import { z } from 'zod';

export const refusalReasonSchema = z.enum([
  'redirect',
  'monitor',
  'taskOutput',
  'command',
  'permission',
]);
export type ChatRefusalReason = z.infer<typeof refusalReasonSchema>;
/**
 * The limits a person can never allow from the studio (secrets, deploys, production, push,
 * publishing, writing an approval record, and a design turn's commit on Autopilot).
 */
export const chatLimitSchema = z.enum([
  'secrets',
  'deploy',
  'push',
  'settings',
  'publish',
  'release',
  'approval',
  'commit',
]);
export type ChatLimit = z.infer<typeof chatLimitSchema>;

/** A tool call's kind, the same words for every agent: a web page or search is `fetch`. */
export const toolVerbSchema = z.enum(['read', 'edit', 'write', 'search', 'ran', 'fetch', 'other']);
export type ToolVerb = z.infer<typeof toolVerbSchema>;
/** The running turn's plan as the agent keeps it (its to-do list): steps finished of all. */
export const turnStepsSchema = z.object({
  done: z.number().int().nonnegative(),
  total: z.number().int().positive(),
});
export type TurnSteps = z.infer<typeof turnStepsSchema>;

export const chatEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string() }),
  z.object({
    kind: z.literal('tool'),
    name: z.string(),
    target: z.string().optional(),
    id: z.string().optional(),
    verb: toolVerbSchema.optional(),
    targets: z.array(z.string()).optional(),
    refused: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('refused'),
    id: z.string(),
    reason: refusalReasonSchema.optional(),
    /** The studio's limits refused the call (their own sentence came back as its result). */
    limit: chatLimitSchema.optional(),
  }),
  z.object({ kind: z.literal('file'), path: z.string() }),
  z.object({ kind: z.literal('error'), message: z.string(), signedOut: z.boolean().optional() }),
  z.object({ kind: z.literal('done'), session: z.string().optional() }),
  turnStepsSchema.extend({ kind: z.literal('steps') }),
]);
export type ChatEvent = z.infer<typeof chatEventSchema>;
