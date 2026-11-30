import { type ApiError, ERRORS, type ErrorCode } from '@buffcore/contracts';
import type { EntityManager } from '@buffcore/db';
import type { T } from '@buffcore/i18n';

/** Marks every `AppError`, so a second installed copy of this package still knows its errors. */
const BRAND = Symbol.for('buffcore.AppError');

/**
 * An expected error with a typed code. Clients show its message key through `t()`;
 * people never see stack traces or raw AI output.
 */
export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly messageKey: string;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode | { code: string; status: number; messageKey: string },
    details?: Record<string, unknown>,
  ) {
    const def = typeof code === 'string' ? { code, ...ERRORS[code] } : code;
    super(def.code);
    this.name = 'AppError';
    this.code = def.code;
    this.status = def.status;
    this.messageKey = def.messageKey;
    if (details) this.details = details;
    (this as Record<symbol, unknown>)[BRAND] = true;
  }
}

/** Whether `error` is an `AppError` from any copy of `@buffcore/server` (not `instanceof`). */
export const isAppError = (error: unknown): error is AppError =>
  typeof error === 'object' && error !== null && (error as Record<symbol, unknown>)[BRAND] === true;

/**
 * The error as sent: the code, key and details, the request ID, and `message`, the key's sentence
 * in the reader's language (`t` is theirs). A client without the key shows `message`; a key that
 * no catalog has leaves it out.
 */
export function errorBody(
  t: T,
  body: Pick<ApiError, 'code' | 'messageKey' | 'details'>,
  requestId: string,
): ApiError {
  let message: string | undefined;
  try {
    const text = t(body.messageKey, body.details);
    if (text !== body.messageKey) message = text;
  } catch {
    // a message that can't be formatted still leaves the key
  }
  return { ...body, ...(message ? { message } : {}), requestId };
}

export const notFound = (details?: Record<string, unknown>) => new AppError('not_found', details);
export const forbidden = (details?: Record<string, unknown>) => new AppError('forbidden', details);

/** A unique index or constraint refused a duplicate (Postgres `23505`). */
const isUniqueClash = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/**
 * `em.flush()`, with a clash against a unique index answered `409 conflict` instead of a 500. The
 * index is what stops two requests at once from both getting in, so write the row and let it
 * decide. `messageKey` is the module's own sentence for the clash (in its catalog); without one,
 * clients read the core text of `conflict`.
 *
 *     ctx.em.create(Place, { accountId, name: body.name });
 *     await flushOrConflict(ctx.em, 'places.errors.nameTaken');
 */
export async function flushOrConflict(em: Pick<EntityManager, 'flush'>, messageKey?: string) {
  try {
    await em.flush();
  } catch (error) {
    if (!isUniqueClash(error)) throw error;
    throw messageKey
      ? new AppError({ code: 'conflict', status: 409, messageKey })
      : new AppError('conflict');
  }
}
