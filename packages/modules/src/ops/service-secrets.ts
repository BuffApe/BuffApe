import {
  type SecretReference,
  type ServiceSetting,
  serviceSetting,
} from '@buffcore/contracts/services';
import { type App, AppError, type Ctx, type ServiceFields } from '@buffcore/server';

/** Stored settings only. Resolved values never enter the settings cache or a row. */
export type StoredFields = Readonly<Record<string, ServiceSetting>>;
type SecretRow = { secrets?: string | null; fields: Record<string, string> };

export const isReference = (value: unknown): value is SecretReference =>
  typeof value === 'object' && value !== null;

export const secretsOf = (row: SecretRow | null | undefined): Record<string, ServiceSetting> =>
  row?.secrets ? JSON.parse(row.secrets) : {};

export const valuesOf = (row: SecretRow | null | undefined): StoredFields =>
  Object.freeze({ ...row?.fields, ...secretsOf(row) });

/** Metadata only; no reference key or value is retained here. */
const external = new WeakMap<ServiceFields, { service: string; field: string }>();

export function secretUnavailable(
  { app }: Pick<Ctx, 'app'>,
  service: string,
  field: string,
  timedOut = false,
): AppError {
  const error = new AppError(
    {
      code: timedOut ? 'service_secret_timed_out' : 'service_secret_unavailable',
      status: 503,
      messageKey: timedOut ? 'ops.errors.secretTimedOut' : 'ops.errors.secretUnavailable',
    },
    { service, field },
  );
  error.message = app.i18n.forLocale('en')(error.messageKey, error.details);
  return error;
}

/** Replace any provider failure, including its stack and cause, at the action boundary. */
export function referenceFailure(
  ctx: Pick<Ctx, 'app'>,
  fields: ServiceFields,
): AppError | undefined {
  const source = external.get(fields);
  if (!source) return undefined;
  const error = new AppError(
    {
      code: 'service_provider_failed',
      status: 502,
      messageKey: 'ops.errors.providerReasonWithheld',
    },
    source,
  );
  error.message = ctx.app.i18n.forLocale('en')(error.messageKey, error.details);
  return error;
}

async function resolveOne(
  app: App,
  service: string,
  field: string,
  value: unknown,
): Promise<string> {
  if (typeof value === 'string') return value;
  const parsed = serviceSetting.safeParse(value);
  if (!parsed.success || typeof parsed.data === 'string')
    throw secretUnavailable({ app }, service, field);
  const resolver = app.resolveSecret;
  if (!resolver) throw secretUnavailable({ app }, service, field);
  const ref = parsed.data.ref;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(secretUnavailable({ app }, service, field, true));
        controller.abort();
      }, 5_000);
    });
    const answer: unknown = await Promise.race([
      Promise.resolve().then(() =>
        resolver(ref, {
          purpose: `${service}.${field}`,
          signal: controller.signal,
        }),
      ),
      deadline,
    ]);
    if (typeof answer !== 'string' || Buffer.byteLength(answer, 'utf8') > 65_536 || !answer.trim())
      throw secretUnavailable({ app }, service, field);
    return answer;
  } catch {
    if (controller.signal.aborted) throw secretUnavailable({ app }, service, field, true);
    throw secretUnavailable({ app }, service, field);
  } finally {
    clearTimeout(timer);
  }
}

/** A fresh set of fields for this action alone. Never cache the returned object. */
export async function resolveServiceFields(
  ctx: Pick<Ctx, 'app'>,
  service: string,
  stored: StoredFields,
): Promise<ServiceFields> {
  const entries = await Promise.all(
    Object.entries(stored).map(
      async ([field, value]) => [field, await resolveOne(ctx.app, service, field, value)] as const,
    ),
  );
  const fields = Object.freeze(Object.fromEntries(entries));
  const source = Object.keys(stored).find((field) => isReference(stored[field]));
  if (source) external.set(fields, { service, field: source });
  return fields;
}
