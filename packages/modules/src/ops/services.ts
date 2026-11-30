import { productionSetup } from '@buffcore/config';
import { Environment } from '@buffcore/contracts/environment';
import type { EntityManager, InferEntity } from '@buffcore/db';
import { type App, type Ctx, has, type ServiceDef, type ServiceFields } from '@buffcore/server';
import { OpsService } from './entities.ts';
import { resolveServiceFields, type StoredFields, valuesOf } from './service-secrets.ts';

/**
 * Services: the providers modules register in their manifest's `services` (e.g. Resend for
 * email), which the Owner sets up, tests and turns on in Admin › Services (`services-admin.ts`).
 * A module's code reads a service's fields with `serviceConfig(ctx, key)` while it is on. Secrets
 * stay encrypted in `ops_services` and reach only that code and the service's own `test`: never a
 * response, the audit log, a log line or an error.
 */

/** How long an API instance trusts what it read: a change reaches every instance within this. */
export const SERVICE_CACHE_MS = 5_000;

export type ServiceRecord = InferEntity<typeof OpsService>;
export interface DeclaredService {
  key: string;
  def: ServiceDef;
}

/** Every service in the composition (the features that are on), in module order. */
export function declaredServices(app: Pick<App, 'modules'>): DeclaredService[] {
  const seen = new Set<string>();
  const list: DeclaredService[] = [];
  for (const m of app.modules) {
    for (const [key, def] of Object.entries(m.services ?? {})) {
      if (seen.has(key)) throw new Error(`Service "${key}" is declared twice`);
      seen.add(key);
      list.push({ key, def });
    }
  }
  return list;
}

const cache = new WeakMap<App, { at: number; on: Map<string, StoredFields> }>();

/** After a change: this instance reads it at once, others within `SERVICE_CACHE_MS`. */
export const forgetServices = (app: App) => cache.delete(app);

async function onServices(app: App): Promise<Map<string, StoredFields>> {
  const hit = cache.get(app);
  if (hit && Date.now() - hit.at < SERVICE_CACHE_MS) return hit.on;
  const rows = await app.orm.em.fork().find(OpsService, { enabled: true });
  const on = new Map(rows.map((r) => [r.key, valuesOf(r)]));
  cache.set(app, { at: Date.now(), on });
  return on;
}

/**
 * A service's fields while it is on, or null while it is off: `await serviceConfig(ctx, 'resend')`.
 * Read through a cache of a few seconds, like kill switches. An undeclared key throws, so a typo
 * can't quietly send nothing.
 */
export async function serviceConfig(
  ctx: Pick<Ctx, 'app'>,
  key: string,
  fields?: readonly string[],
): Promise<ServiceFields | null> {
  const stored = await storedServiceConfig(ctx, key);
  if (!stored) return null;
  const selected = fields
    ? Object.fromEntries(Object.entries(stored).filter(([k]) => fields.includes(k)))
    : stored;
  return resolveServiceFields(ctx, key, selected);
}

/** Presence and public fields only: listing options must never fetch credentials. */
export async function storedServiceConfig(
  ctx: Pick<Ctx, 'app'>,
  key: string,
): Promise<StoredFields | null> {
  const { app } = ctx;
  if (!declaredServices(app).some((s) => s.key === key))
    throw new Error(`Undeclared service "${key}"`);
  // `ops` is core; only a test's partial composition leaves it out, and then nothing is on.
  if (!has(app, 'ops')) return null;
  return (await onServices(app)).get(key) ?? null;
}

/**
 * Where email goes, for Admin › Environment: the email service that's on, or else the test
 * outbox, files in development, and nowhere in production. A new email provider adds its key to
 * Environment's `email` (and its label to the admin catalog).
 */
export async function emailMode(ctx: Pick<Ctx, 'app'>): Promise<Environment['email']> {
  const { app } = ctx;
  const on = await onServices(app);
  const service = declaredServices(app).find((s) => s.def.channel === 'email' && on.has(s.key));
  if (service) return Environment.shape.email.parse(service.key);
  const env = app.env.APE_ENV;
  return env === 'test' ? 'outbox' : productionSetup(env) ? 'none' : 'files';
}

/**
 * For a product's development seeds: a service set up with these values and left off, for the
 * Owner to test and turn on. A service already set up is left as it is.
 */
export async function seedService(
  em: EntityManager,
  key: string,
  values: { fields: Record<string, string>; secrets: Record<string, string> },
): Promise<void> {
  if (await em.findOne(OpsService, { key })) return;
  em.create(OpsService, {
    key,
    enabled: false,
    fields: values.fields,
    secrets: JSON.stringify(values.secrets),
    changedAt: new Date(),
    changedBy: 'system',
  });
  await em.flush();
}
