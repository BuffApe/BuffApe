import { z } from 'zod';
import { AGENT_IDS } from './workbench-agents.ts';

/**
 * Fresh agents' turns (0.8.43): a read-only review of a planning step before Save, and the
 * critique after a passing full prototype snapshot. Neither shares the step's session.
 */
export const REVIEW_STEPS = ['brief', 'plan', 'journeys', 'structure'] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];
export const freshStepSchema = z.enum([...REVIEW_STEPS, 'prototype']);
export type FreshStep = z.infer<typeof freshStepSchema>;
/** A review returns at most this many findings, one sentence each. */
export const MAX_FINDINGS = 7;
export const FINDING_LENGTH = 400;
export const CRITIQUE_FILE = 'design/critique.md';

export const freshFindingSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  text: z.string().min(1).max(FINDING_LENGTH),
  /** Taken: sent to the step's chat. Left: hidden. */
  answer: z.enum(['taken', 'left']).optional(),
});
export type FreshFinding = z.infer<typeof freshFindingSchema>;

/** One fresh turn as the studio measured it: its agent, when it started, its time. */
const freshTurnSchema = z.object({
  state: z.enum(['running', 'done', 'failed']),
  agent: z.enum(AGENT_IDS),
  at: z.iso.datetime(),
  seconds: z.number().int().nonnegative().optional(),
});
export const freshReviewSchema = freshTurnSchema.extend({
  findings: z.array(freshFindingSchema).max(MAX_FINDINGS),
  /** On Autopilot the studio sent every finding to the step's chat in one turn, at this time. */
  auto: z.object({ at: z.iso.datetime() }).optional(),
});
export type FreshReview = z.infer<typeof freshReviewSchema>;
export const freshCritiqueSchema = freshTurnSchema.extend({
  /** The change the Prototype page snapshotted; absent for a snapshot the step's agent took. */
  change: z
    .string()
    .regex(/^C-\d{3,}$/)
    .optional(),
  /** The passing full snapshot it read (`prototype/snapshots/<commit>`): one critique each. */
  report: z
    .string()
    .regex(/^prototype\/snapshots\/[a-f0-9]{7,64}$/)
    .optional(),
  /** Present once the critique is written. */
  file: z.literal(CRITIQUE_FILE).optional(),
});
export type FreshCritique = z.infer<typeof freshCritiqueSchema>;

/** `GET /api/fresh/:step`: the step's review, or the prototype's critique. */
export const freshReplySchema = z.object({
  review: freshReviewSchema.optional(),
  critique: freshCritiqueSchema.optional(),
});
export type FreshReply = z.infer<typeof freshReplySchema>;
/** `POST /api/fresh/:step/answer`: Take or Leave one finding. */
export const freshAnswerBody = z.strictObject({
  id: freshFindingSchema.shape.id,
  answer: z.enum(['take', 'leave']),
});
/**
 * `POST /api/fresh/:step/answers`: Fix (take) or Not now (leave) several findings at once (S1T).
 * `POST /api/fresh/:step/again` (no body) starts a new review of the step on demand.
 */
export const freshAnswersBody = z.strictObject({
  ids: z.array(freshFindingSchema.shape.id).min(1).max(MAX_FINDINGS),
  answer: z.enum(['take', 'leave']),
});
/** `POST /api/agents/review`: the review before Save, on or off. */
export const reviewSettingBody = z.strictObject({ on: z.boolean() });
