import type { GatewayError } from '@buffcore/contracts/gateway';
import { type App, AppError, type Ctx, isAppError, redactText } from '@buffcore/server';

/**
 * The gateway's refusals and failures, in OpenAI's error shape (`{ error: { message, type, param,
 * code } }`), so any OpenAI client reads them. Each is an `AppError`: its code, status and message
 * key; `details` fills the message, and `details.param` names the field it is about.
 */

const refusal =
  (code: string, status: number, key: string) => (details?: Record<string, unknown>) =>
    new AppError({ code, status, messageKey: `gateway.errors.${key}` }, details);

/** No gateway key, or one that doesn't work (also an API key sent here). */
export const invalidKey = refusal('invalid_api_key', 401, 'invalidKey');
export const invalidRequest = refusal('invalid_request', 400, 'invalidRequest');
export const modelNotFound = refusal('model_not_found', 404, 'modelNotFound');
/** None of the models named can answer here: not cleared for the class, or can't do what's asked. */
export const modelNotAllowed = refusal('model_not_allowed', 403, 'modelNotAllowed');
/** Each model named is resting after a rate limit or a server error. */
export const modelResting = refusal('model_unavailable', 503, 'modelResting');
/** Every model named failed before any output; or, unstreamed, the one answering stopped partway. */
export const modelFailed = refusal('model_failed', 502, 'modelFailed');
export const switchedOff = refusal('switched_off', 503, 'switchedOff');
export const dailyCap = refusal('daily_cap_reached', 429, 'dailyCap');

/** OpenAI's error type for a status. */
function typeOf(status: number, code: string): string {
  if (code === 'daily_cap_reached') return 'insufficient_quota';
  if (status === 401) return 'authentication_error';
  if (status === 403) return 'permission_error';
  if (status === 429) return 'rate_limit_error';
  return status >= 500 ? 'server_error' : 'invalid_request_error';
}

/** The body for an `AppError` in the reader's language (`t` is theirs). */
export function errorBody(t: Ctx['t'], error: AppError): GatewayError {
  // The doors' own refusals, in the words OpenAI clients know.
  const code =
    error.code === 'api_key_invalid'
      ? 'invalid_api_key'
      : error.code === 'rate_limited'
        ? 'rate_limit_exceeded'
        : error.code;
  const key = code === 'invalid_api_key' ? 'gateway.errors.invalidKey' : error.messageKey;
  const param = error.details?.param;
  return {
    error: {
      message: t(key, error.details),
      type: typeOf(error.status, code),
      param: typeof param === 'string' ? param : null,
      code,
    },
  };
}

/** What an error becomes: an expected one as it is; a framework 4xx as a bad request; else nothing. */
function expected(error: unknown): AppError | undefined {
  if (isAppError(error)) return error;
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  if (typeof status === 'number' && status < 500) {
    return new AppError({ code: 'invalid_request', status, messageKey: 'core.errors.badRequest' });
  }
  return undefined;
}

/** What the error handler needs of a request. */
interface Failed {
  id: string;
  method: string;
  ctx?: Ctx;
  log: Ctx['log'];
  routeOptions: { url?: string | undefined };
}

/**
 * The gateway's answer to an error on its routes: every error in OpenAI's shape. An unexpected one
 * is logged scrubbed and reported as any API error is, and answers 500.
 */
export async function errorAnswer(
  app: App,
  error: unknown,
  request: Failed,
): Promise<{ status: number; body: GatewayError }> {
  const t = request.ctx?.t ?? app.i18n.forLocale('en');
  const known = expected(error);
  if (known) return { status: known.status, body: errorBody(t, known) };
  const { name, message } = error instanceof Error ? error : new Error(String(error));
  request.log.error({ error: { type: name, message: redactText(message) } }, 'unhandled error');
  const report = {
    source: 'api' as const,
    requestId: request.id,
    where: `${request.method} ${request.routeOptions.url ?? 'unknown'}`,
    release: app.env.APE_RELEASE,
  };
  await app.hooks.call('server.onError', error, report, app).catch(() => undefined);
  return { status: 500, body: errorBody(t, new AppError('internal')) };
}
