import type { ServiceSetting } from '@buffcore/contracts/services';
import { AppError, type Ctx } from '@buffcore/server';
import { OpsService } from './entities.ts';
import type { StoredFields } from './service-secrets.ts';
import { type DeclaredService, forgetServices, type ServiceRecord } from './services.ts';

type Values = Record<string, string>;
export type Tested = Pick<ServiceRecord, 'testedAt' | 'testOk' | 'testReason'>;

export const serviceIncomplete = (missing: string[]) =>
  new AppError(
    { code: 'service_incomplete', status: 409, messageKey: 'ops.errors.serviceIncomplete' },
    { missing },
  );

/**
 * Refuse unless every field the service needs is set (the error names the fields, never values),
 * and the service takes them in this environment (its `refuse`).
 */
export function requireUsable(ctx: Ctx, { key, def }: DeclaredService, values: StoredFields): void {
  const missing = Object.entries(def.fields)
    .filter(([name, field]) => !field.optional && !values[name])
    .map(([name]) => name);
  if (missing.length > 0) throw serviceIncomplete(missing);
  const plain = Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, typeof v === 'string' ? v : '[external]']),
  );
  const reason = def.refuse?.(plain, ctx.app.env);
  if (reason)
    throw new AppError(
      { code: 'service_refused', status: 409, messageKey: reason },
      { service: key, reason },
    );
}

const withoutEmpty = <T extends ServiceSetting>(values: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''));

/** Write the row (the column encrypts the secrets) and drop this instance's cache. */
export async function save(
  ctx: Ctx,
  service: DeclaredService,
  next: {
    enabled: boolean;
    plain: Values;
    secrets: Record<string, ServiceSetting>;
    tested: Tested | null;
  },
): Promise<ServiceRecord> {
  const secrets = withoutEmpty(next.secrets);
  const row = await ctx.em.upsert(OpsService, {
    key: service.key,
    enabled: next.enabled,
    fields: withoutEmpty(next.plain),
    secrets: Object.keys(secrets).length > 0 ? JSON.stringify(secrets) : null,
    testedAt: next.tested?.testedAt ?? null,
    testOk: next.tested?.testOk ?? null,
    testReason: next.tested?.testReason ?? null,
    changedAt: new Date(),
    changedBy: ctx.actor?.id ?? 'system',
  });
  forgetServices(ctx.app);
  return row;
}

export const testOf = (row: ServiceRecord | null): Tested | null =>
  row?.testedAt ? { testedAt: row.testedAt, testOk: row.testOk, testReason: row.testReason } : null;
