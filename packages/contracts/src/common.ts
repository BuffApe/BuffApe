import { z } from 'zod';

/** Record IDs are UUIDv7. */
export const zId = z.uuid();

/** Selects the account a member session acts for on an HTTP request. */
export const ACCOUNT_HEADER = 'x-account-id';

/** A BCP 47 language tag, e.g. `es-US`. */
export const zLocale = z
  .string()
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'a language tag like es-US');

/**
 * The one error shape (CONNECT.md). Clients show `messageKey` through `t()`, in the reader's
 * language, and fall back to `message` (the server's sentence in that language) when their
 * catalogs lack the key; `details` holds field problems for validation errors.
 */
export const ApiError = z.object({
  code: z.string(),
  messageKey: z.string(),
  message: z.string().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiError>;

/** Core error codes, each with its HTTP status and message key. */
export const ERRORS = {
  validation_failed: { status: 400, messageKey: 'core.errors.validationFailed' },
  unauthenticated: { status: 401, messageKey: 'core.errors.unauthenticated' },
  forbidden: { status: 403, messageKey: 'core.errors.forbidden' },
  /** A rule refuses this call (the `rules` package): an Owner's, or a package's default. */
  rule_refused: { status: 403, messageKey: 'core.errors.ruleRefused' },
  not_found: { status: 404, messageKey: 'core.errors.notFound' },
  conflict: { status: 409, messageKey: 'core.errors.conflict' },
  two_factor_required: { status: 403, messageKey: 'core.errors.twoFactorRequired' },
  bad_request: { status: 400, messageKey: 'core.errors.badRequest' },
  rate_limited: { status: 429, messageKey: 'core.errors.rateLimited' },
  internal: { status: 500, messageKey: 'core.errors.internal' },
} as const;
export type ErrorCode = keyof typeof ERRORS;

/** `?cursor=…&limit=…` on every list route. */
export const cursorQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** `{ items, nextCursor }` for every list route. */
export function page<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

/**
 * Who acted, kept on audit rows, events and AI calls: the kernel's five kinds, in three families
 * (people `member`, staff `operator`, machines `client`, `agent` and `system`). A package adds
 * its own kinds through identity's `actorKinds` registry (IDENTITY_ACCESS.md).
 */
export const ACTOR_KINDS = ['member', 'operator', 'agent', 'client', 'system'] as const;
export type CoreActorKind = (typeof ACTOR_KINDS)[number];
/** One of the kernel's kinds, or one a package adds (identity's `actorKinds`). */
export type ActorKind = CoreActorKind | (string & {});

/**
 * The kind of a sensitive mark (PRIVACY_SECURITY.md): BuffCore's `contact` and `content`, or one
 * of the product's own (a tutoring app: `child_content`, `learning_record`).
 */
export type SensitiveKind = 'contact' | 'content' | (string & {});

export const ok = z.object({ ok: z.literal(true) });
