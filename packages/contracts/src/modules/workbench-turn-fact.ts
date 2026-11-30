import { z } from 'zod';

/**
 * How a chat's latest turn stands, read from its stored record and never stored itself: running
 * only while its run is in flight; otherwise ended, with how (finished, stopped or failed), the
 * studio's own reason and the agent's last message. `startedAgent` is false when the agent never
 * produced output or a tool call, so nothing it did needs undoing.
 */
export const turnFactSchema = z.object({
  state: z.enum(['running', 'ended']),
  how: z.enum(['finished', 'stopped', 'failed']).optional(),
  reason: z.string().max(400).optional(),
  lastMessage: z.string().max(400).optional(),
  startedAt: z.iso.datetime().optional(),
  endedAt: z.iso.datetime().optional(),
  startedAgent: z.boolean(),
  /** The studio already ran this turn again by itself once, because it died before the agent began. */
  retried: z.boolean().optional(),
});
export type TurnFact = z.infer<typeof turnFactSchema>;
