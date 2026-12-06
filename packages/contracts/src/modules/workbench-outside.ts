import { z } from 'zod';
import { studioRelativeUrlSchema } from './workbench-host-parts.ts';

function plainText(max: number, min = 0) {
  return z
    .string()
    .min(min)
    .max(max)
    .refine((value) => !/[\p{Cc}\p{Bidi_Control}]/u.test(value));
}

function uniqueIds(items: readonly { id: string }[]) {
  return new Set(items.map(({ id }) => id)).size === items.length;
}

const encoder = new TextEncoder();
function withinAnswerLimit(answer: object) {
  return encoder.encode(JSON.stringify(answer)).byteLength <= 256 * 1024;
}

export const outsideSourceSchema = plainText(40, 1);
export const outsideIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/);
const outsideLinkSchema = plainText(2048, 1).refine((value) => {
  if (value.startsWith('/')) return studioRelativeUrlSchema.safeParse(value).success;
  // An explicit authority makes the link absolute in the browser, with no userinfo.
  if (
    value.trim() !== value ||
    value.includes('\\') ||
    !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value)
  )
    return false;
  return URL.canParse(value);
});

const outsideOptionSchema = z.strictObject({ id: outsideIdSchema, label: plainText(60, 1) });
export const outsideTopicSchema = z
  .strictObject({
    id: outsideIdSchema,
    title: plainText(120, 1),
    count: z.number().int().min(0).max(1_000_000_000).optional(),
    state: z.enum(['new', 'back', 'planned', 'gone', 'ignored']),
    link: outsideLinkSchema.optional(),
    summary: plainText(280),
    options: z.array(outsideOptionSchema).max(4).refine(uniqueIds).optional(),
    recommended: outsideIdSchema.optional(),
  })
  .refine(({ options, recommended }) => {
    return recommended === undefined || options?.some(({ id }) => id === recommended) === true;
  });

export const outsideChangeSchema = z.strictObject({
  id: outsideIdSchema,
  title: plainText(120, 1),
  state: z.enum(['waiting', 'building', 'ready', 'done']),
  checks: z.enum(['passed', 'running', 'failed']).optional(),
  link: outsideLinkSchema.optional(),
  summary: plainText(160),
});

const topics = z.array(outsideTopicSchema).max(50).refine(uniqueIds);
const changes = z.array(outsideChangeSchema).max(50).refine(uniqueIds);
export const outsideIssuesReadSchema = z.strictObject({ topics }).refine(withinAnswerLimit);
export const outsideChangesReadSchema = z.strictObject({ changes }).refine(withinAnswerLimit);

const source = outsideSourceSchema;
const unknown = z.strictObject({ source, state: z.literal('unknown') });
const ok = z.literal('ok');
export const outsideReplySchema = z.strictObject({
  issues: z
    .discriminatedUnion('state', [z.strictObject({ source, state: ok, topics }), unknown])
    .refine((reply) => reply.state === 'unknown' || withinAnswerLimit({ topics: reply.topics }))
    .optional(),
  changes: z
    .discriminatedUnion('state', [z.strictObject({ source, state: ok, changes }), unknown])
    .refine((reply) => reply.state === 'unknown' || withinAnswerLimit({ changes: reply.changes }))
    .optional(),
});

const sourceDescriptor = z.strictObject({ source });
export const outsideStateSchema = z.strictObject({
  issues: sourceDescriptor.optional(),
  changes: sourceDescriptor.optional(),
  answers: z.literal(true).optional(),
  /** The host registered `changes.act`: a person with the build right may press Merge. */
  merges: z.literal(true).optional(),
});

/** `POST /api/outside/merge`: a person's Merge on one outside change. */
export const outsideMergeBodySchema = z.strictObject({ change: outsideIdSchema });
/** What a host's `changes.act` answers; the studio says it in its own words. */
export const outsideActAnswerSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('merged'), receipt: plainText(2048, 1).optional() }),
  z.strictObject({ status: z.literal('refused'), code: outsideIdSchema }),
  z.strictObject({ status: z.literal('pending') }),
]);
/**
 * The host's answer, or why it was not asked or not heard: `busy` (another merge holds the
 * queue), `timeout` and `error` (it threw or answered out of form).
 */
export const outsideMergeReplySchema = z.union([
  outsideActAnswerSchema,
  z.strictObject({ status: z.enum(['busy', 'timeout', 'error']) }),
]);

export type OutsideTopic = z.infer<typeof outsideTopicSchema>;
export type OutsideChange = z.infer<typeof outsideChangeSchema>;
export type OutsideIssuesRead = z.infer<typeof outsideIssuesReadSchema>;
export type OutsideChangesRead = z.infer<typeof outsideChangesReadSchema>;
export type OutsideReply = z.infer<typeof outsideReplySchema>;
export type OutsideState = z.infer<typeof outsideStateSchema>;
export type OutsideActAnswer = z.infer<typeof outsideActAnswerSchema>;
export type OutsideMergeReply = z.infer<typeof outsideMergeReplySchema>;
