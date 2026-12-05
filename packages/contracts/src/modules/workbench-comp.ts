import { z } from 'zod';
import { approvalSchema } from './approvals.ts';

/** Which surface comes first (`Surface:` in `plan/structure.md`); absent is desktop. */
export const firstSurfaceSchema = z.enum(['desktop', 'phone']);
export type FirstSurface = z.infer<typeof firstSurfaceSchema>;

/** The person's answer to "Which surface comes first?", written into the structure file's header. */
export const structureSurfaceBodySchema = z.strictObject({ surface: firstSurfaceSchema });

/** A picture the comp page shows, fetched by its name from the comp's picture route. */
const pictureName = z.string().regex(/^(?:screen-\d{1,2}-(?:light|dark)|reference-\d{1,2})$/);

/** One deciding screen of the comp: its scene and its pictures at the main width. */
export const compScreenSchema = z.strictObject({
  key: z.string().min(1).max(100),
  title: z.string().max(200),
  light: pictureName.optional(),
  dark: pictureName.optional(),
});

/** The look on three screens: the newest comp snapshot, the references and the approval. */
export const prototypeCompReplySchema = z.strictObject({
  surface: firstSurfaceSchema,
  /** The width the comp is judged at: the product's desktop frame, or the phone's 390. */
  width: z.number().int().positive(),
  screens: z.array(compScreenSchema).max(12),
  /**
   * Reference pictures from `design/references.md`, in its order; screen n sits beside the nth.
   * `null` keeps a listed picture's place when it cannot be shown (missing, a web address, or
   * outside the product's folder under a host): the page draws the placeholder there.
   */
  references: z.array(pictureName.nullable()).max(12),
  /** What Approve the look signs; absent while no comp snapshot exists. */
  fingerprint: z.string().max(200).optional(),
  /** Whether a person's approval holds for this comp. */
  approved: z.boolean(),
  approval: approvalSchema.nullable(),
  /** Under a host's authority: why the host did not confirm the approval (refused, error, timeout). */
  approvalRefusal: z.string().max(500).optional(),
});
export type PrototypeCompReply = z.infer<typeof prototypeCompReplySchema>;

/** `POST /api/approve` for the comp: a person approves the comp the page showed. */
export const compApprovalBodySchema = z.strictObject({
  kind: z.literal('comp'),
  fingerprint: z.string().min(1).max(200),
});
