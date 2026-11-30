import { productionSetup } from '@buffcore/config';
import {
  type NONE_ON,
  type ServiceRow,
  type ServiceSetting,
  serviceSetting,
} from '@buffcore/contracts/services';
import {
  type App,
  AppError,
  type Ctx,
  notFound,
  ONE_SERVICE_CHANNELS,
  type ServiceFields,
  type ServiceTestResult,
} from '@buffcore/server';
import { OpsService } from './entities.ts';
import { requireUsable, save, serviceIncomplete, type Tested, testOf } from './service-fields.ts';
import {
  isReference,
  referenceFailure,
  resolveServiceFields,
  secretsOf,
  secretUnavailable,
  valuesOf,
} from './service-secrets.ts';
import { type DeclaredService, declaredServices, type ServiceRecord } from './services.ts';

/**
 * Admin ? Services: the Owner lists the services, sets their fields, turns them on or off and
 * tests them. Every change is audited by the server, which records the route and the service,
 * never a value. A secret goes in, and never comes back out.
 */

type Values = Record<string, string>;

/** What a channel's messages do while none of its services is on, in this environment. */
export function noneOn(env: App['env']): (typeof NONE_ON)[number] {
  return env.APE_ENV === 'test' ? 'kept' : productionSetup(env.APE_ENV) ? 'failed' : 'files';
}

/** A service as the Owner sees it: a secret's value never goes in, only whether it is set. */
function toRow({ key, def }: DeclaredService, row: ServiceRecord | null): ServiceRow {
  const secrets = secretsOf(row);
  return {
    key,
    channel: def.channel,
    label: def.label,
    on: row?.enabled === true,
    lastTest: row?.testedAt
      ? { at: row.testedAt.toISOString(), ok: row.testOk === true, reason: row.testReason ?? null }
      : null,
    fields: Object.entries(def.fields).map(([name, field]) => ({
      key: name,
      label: field.label,
      secret: field.secret === true,
      optional: field.optional === true,
      generated: field.generated === true,
      choices: field.choices ? [...field.choices] : null,
      value: field.secret ? null : (row?.fields[name] ?? null),
      set: Object.hasOwn(field.secret ? secrets : (row?.fields ?? {}), name),
      ...(field.secret && isReference(secrets[name]) ? { external: true } : {}),
    })),
    needs: def.needs ?? null,
    note: def.note ?? null,
    changedAt: row?.changedAt.toISOString() ?? null,
    changedBy: row?.changedBy ?? null,
  };
}

const fieldUnknown = (field: string) =>
  new AppError(
    { code: 'service_field_unknown', status: 400, messageKey: 'ops.errors.serviceFieldUnknown' },
    { field },
  );

/** Another service must be on first (`needs`), or stays on while this one is: names it, by key. */
const serviceNeeds = (code: 'service_needs' | 'service_needed', service: string) =>
  new AppError(
    {
      code,
      status: 409,
      messageKey: code === 'service_needs' ? 'ops.errors.serviceNeeds' : 'ops.errors.serviceNeeded',
    },
    { service },
  );

/** One service of this channel at a time: names the one that's on, by key. */
const channelTaken = (channel: string, service: string) =>
  new AppError(
    { code: 'channel_taken', status: 409, messageKey: 'ops.errors.channelTaken' },
    { channel, service },
  );

const isOn = async (ctx: Ctx, key: string) =>
  (await ctx.em.findOne(OpsService, { key }))?.enabled === true;

function declared(ctx: Ctx, key: string): DeclaredService {
  const found = declaredServices(ctx.app).find((s) => s.key === key);
  if (!found) throw notFound({ service: key });
  return found;
}

/** In a channel that sends through one service at a time, refuse while another is on. */
async function requireChannelFree(ctx: Ctx, { key, def }: DeclaredService): Promise<void> {
  if (!ONE_SERVICE_CHANNELS.includes(def.channel)) return;
  for (const other of declaredServices(ctx.app)) {
    if (other.key !== key && other.def.channel === def.channel && (await isOn(ctx, other.key)))
      throw channelTaken(def.channel, other.key);
  }
}

/** Every declared service, set or not. */
export async function serviceRows(
  ctx: Ctx,
): Promise<{ items: ServiceRow[]; noneOn: (typeof NONE_ON)[number] }> {
  const rows = new Map((await ctx.em.find(OpsService, {})).map((r) => [r.key, r]));
  return {
    items: declaredServices(ctx.app).map((s) => toRow(s, rows.get(s.key) ?? null)),
    noneOn: noneOn(ctx.app.env),
  };
}

/**
 * Set fields: each given value replaces the old one (a secret too), an empty one clears it, and
 * the rest stay. Any change makes the service untested again. A service that is on keeps every
 * field it needs, and settings it takes here.
 */
export async function setFields(
  ctx: Ctx,
  key: string,
  given: Record<string, ServiceSetting>,
): Promise<ServiceRow> {
  const service = declared(ctx, key);
  const row = await ctx.em.findOne(OpsService, { key });
  const plain: Values = { ...row?.fields };
  const secrets = secretsOf(row);
  for (const [name, value] of Object.entries(given)) {
    if (!Object.hasOwn(service.def.fields, name)) throw fieldUnknown(name);
    const parsed = serviceSetting.safeParse(value);
    if (!parsed.success || (isReference(value) && !service.def.fields[name]?.secret))
      throw fieldUnknown(name);
    if (isReference(value) && !ctx.app.resolveSecret) throw secretUnavailable(ctx, key, name);
    if (service.def.fields[name]?.secret) secrets[name] = parsed.data;
    else if (typeof parsed.data === 'string') plain[name] = parsed.data;
  }
  if (key === 'web' && isReference(secrets.privateKey) && !plain.publicKey)
    throw serviceIncomplete(['publicKey']);
  if (row?.enabled) requireUsable(ctx, service, { ...plain, ...secrets });
  const enabled = row?.enabled ?? false;
  return toRow(service, await save(ctx, service, { enabled, plain, secrets, tested: null }));
}

/**
 * The row's values, with the `generated` fields that have none made by the service (web push:
 * its keys). A value already set is never replaced.
 */
async function withGenerated(ctx: Ctx, { key, def }: DeclaredService, row: ServiceRecord | null) {
  const plain: Values = { ...row?.fields };
  const secrets = secretsOf(row);
  if (key === 'web' && isReference(secrets.privateKey) && !plain.publicKey)
    throw serviceIncomplete(['publicKey']);
  const unset = Object.entries(def.fields)
    .filter(([name, field]) => field.generated && !plain[name] && !secrets[name])
    .map(([name]) => name);
  if (!def.generate || unset.length === 0) return { plain, secrets, made: false };
  const values = await def.generate(ctx);
  const made = unset.filter((name) => values[name]);
  for (const name of made) (def.fields[name]?.secret ? secrets : plain)[name] = values[name] ?? '';
  return { plain, secrets, made: made.length > 0 };
}

/** Turn a service on, once every field it needs is set and its channel has room for it. */
export async function turnOn(ctx: Ctx, key: string): Promise<ServiceRow> {
  const service = declared(ctx, key);
  const { needs } = service.def;
  if (needs && !(await isOn(ctx, needs))) throw serviceNeeds('service_needs', needs);
  await requireChannelFree(ctx, service);
  const row = await ctx.em.findOne(OpsService, { key });
  const { plain, secrets, made } = await withGenerated(ctx, service, row);
  requireUsable(ctx, service, { ...plain, ...secrets });
  const tested = made ? null : testOf(row);
  return toRow(service, await save(ctx, service, { enabled: true, plain, secrets, tested }));
}

/** Turn a service off, keeping its fields and last test. */
export async function turnOff(ctx: Ctx, key: string): Promise<ServiceRow> {
  const service = declared(ctx, key);
  for (const other of declaredServices(ctx.app)) {
    if (other.def.needs === key && (await isOn(ctx, other.key)))
      throw serviceNeeds('service_needed', other.key);
  }
  const row = await ctx.em.findOne(OpsService, { key });
  const next = { plain: { ...row?.fields }, secrets: secretsOf(row), tested: testOf(row) };
  return toRow(service, await save(ctx, service, { enabled: false, ...next }));
}

/** The provider's reason, without any secret in it (a provider may echo what it was sent). */
function scrub(reason: string, secrets: Values): string {
  const spans: [number, number][] = [];
  for (const value of Object.values(secrets)) {
    if (!value) continue;
    for (let at = reason.indexOf(value); at !== -1; at = reason.indexOf(value, at + 1))
      spans.push([at, at + value.length]);
  }
  let out = '';
  let end = 0;
  for (const [start, stop] of spans.sort((a, b) => a[0] - b[0])) {
    if (start > end || end === 0) out += `${reason.slice(end, start)}[secret]`;
    end = Math.max(end, stop);
  }
  return (out + reason.slice(end)).slice(0, 500);
}

function testReason(
  ctx: Ctx,
  service: DeclaredService,
  values: ServiceFields,
  reason: string,
): string {
  const hidden = referenceFailure(ctx, values);
  if (hidden) return hidden.message;
  const secrets = Object.fromEntries(
    Object.entries(service.def.fields)
      .filter(([, field]) => field.secret)
      .map(([name]) => [name, values[name] ?? '']),
  );
  return scrub(reason, secrets);
}

async function tryTest(
  ctx: Ctx,
  service: DeclaredService,
  row: ServiceRecord,
): Promise<ServiceTestResult> {
  let values: ServiceFields | undefined;
  try {
    values = await resolveServiceFields(ctx, service.key, valuesOf(row));
    const result = await service.def.test(ctx, values);
    return result.ok
      ? result
      : { ok: false, reason: testReason(ctx, service, values, result.reason) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: values ? testReason(ctx, service, values, reason) : reason };
  }
}

/**
 * Test the saved fields, on or off; the result becomes the service's status. Fields it makes
 * itself are made and saved first. The result is kept only if the fields didn't change while it
 * ran, so a result always belongs to the fields it tested.
 */
export async function runTest(ctx: Ctx, key: string): Promise<ServiceRow> {
  const service = declared(ctx, key);
  let row = await ctx.em.findOne(OpsService, { key });
  const { plain, secrets, made } = await withGenerated(ctx, service, row);
  requireUsable(ctx, service, { ...plain, ...secrets });
  if (!row || made) {
    const enabled = row?.enabled ?? false;
    row = await save(ctx, service, { enabled, plain, secrets, tested: null });
  }
  const result = await tryTest(ctx, service, row);
  const tested: Tested = {
    testedAt: new Date(),
    testOk: result.ok,
    testReason: result.ok ? null : result.reason,
  };
  await ctx.em.nativeUpdate(OpsService, { key, changedAt: row.changedAt }, tested);
  return toRow(service, await ctx.em.fork().findOne(OpsService, { key }));
}
