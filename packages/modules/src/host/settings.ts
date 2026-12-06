import type { HostSettingsConfig } from '@buffcore/config';
import {
  HOST_KIND,
  type HostSettings,
  type proposeHostSettings,
  type ServiceSetting,
} from '@buffcore/contracts/services';
import { AppError, type Ctx, type Describe, forbidden } from '@buffcore/server';
import { activeOperators } from '../identity/index.ts';
import { declaredServices, serviceRows, setFields } from '../ops/index.ts';

/**
 * The host's path (HS1): the host's agent reads the allow-listed fields of the product's host
 * service and proposes a change; an Owner approves it in Automation › Approvals, and only then is
 * it set, through the same function as Admin › Services. A secret field is proposed only as a
 * reference the host keeps, and is never read back: not its value, not its reference.
 */

export const PROPOSE = 'host.propose_settings';

/** The product's allow-list; the package is composed only when it has one. */
function allowList(ctx: Pick<Ctx, 'app'>): HostSettingsConfig {
  const host = ctx.app.product.hostSettings;
  if (!host) throw forbidden();
  return host;
}

/** At start: the allow-list names a declared service and only its fields. */
export function checkAllowList(app: Ctx['app']): void {
  const host = allowList({ app });
  const service = declaredServices(app).find((s) => s.key === host.service);
  if (!service) throw new Error(`hostSettings names the undeclared service "${host.service}"`);
  for (const field of host.fields) {
    if (!Object.hasOwn(service.def.fields, field))
      throw new Error(`hostSettings names "${field}", which ${host.service} doesn't have`);
  }
}

/** Every caller but the host's agent is refused, the Owner and other machines too. */
function requireHost(ctx: Ctx): HostSettingsConfig {
  if (ctx.actor?.kind !== HOST_KIND) throw forbidden();
  return allowList(ctx);
}

const fieldClosed = (field: string) =>
  new AppError(
    { code: 'host_field_closed', status: 403, messageKey: 'host.errors.fieldClosed' },
    { field },
  );
const secretLiteral = (field: string) =>
  new AppError(
    { code: 'host_secret_literal', status: 400, messageKey: 'host.errors.secretLiteral' },
    { field },
  );
const referencePlain = (field: string) =>
  new AppError(
    { code: 'host_reference_plain', status: 400, messageKey: 'host.errors.referencePlain' },
    { field },
  );
/**
 * Characters that could make an approval line read as something else: controls (C0 and C1),
 * format characters (direction marks and overrides, zero-width ones) and line separators.
 */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const valueUnsafe = (field: string) =>
  new AppError(
    { code: 'host_value_unsafe', status: 400, messageKey: 'host.errors.valueUnsafe' },
    { field },
  );
const nothingProposed = new AppError({
  code: 'host_nothing_proposed',
  status: 400,
  messageKey: 'host.errors.nothingProposed',
});

/** The allow-listed fields as Admin › Services shows them: a secret only as set or not. */
export async function readHostFields(ctx: Ctx): Promise<HostSettings> {
  const { service, fields } = requireHost(ctx);
  const row = (await serviceRows(ctx)).items.find((s) => s.key === service);
  return {
    service,
    fields: (row?.fields ?? [])
      .filter((f) => fields.includes(f.key))
      .map(({ external: _external, ...field }) => field),
  };
}

/**
 * A proposal names only allow-listed fields, at least one; a plain one only as text, a secret one
 * only as `{ ref }`. Checked before it waits (the route's `check`) and again when it runs (an Owner
 * may edit a draft). A literal secret is refused with a denied audit row naming the field alone.
 */
export async function checkProposal(
  ctx: Ctx,
  given: Record<string, ServiceSetting>,
): Promise<void> {
  const { service, fields } = requireHost(ctx);
  const declared = declaredServices(ctx.app).find((s) => s.key === service);
  const names = Object.keys(given);
  if (names.length === 0) throw nothingProposed;
  for (const name of names) {
    if (!fields.includes(name) || !declared) throw fieldClosed(name);
    const secret = declared.def.fields[name]?.secret === true;
    if (!secret && typeof given[name] !== 'string') throw referencePlain(name);
    if (secret && typeof given[name] === 'string') {
      await ctx.app.hooks.call('server.audit', ctx, {
        action: PROPOSE,
        result: 'denied',
        detail: { field: name, code: 'host_secret_literal' },
      });
      throw secretLiteral(name);
    }
    const value = given[name];
    const text = typeof value === 'string' ? value : value?.ref;
    if (text !== undefined && UNSAFE.test(text)) throw valueUnsafe(name);
  }
}

/** It runs only from an approval of this action, by an Owner who is still active. */
async function requireOwnerApproval(ctx: Ctx): Promise<void> {
  const approval = ctx.approval;
  if (approval?.action !== PROPOSE) throw forbidden();
  const [approver] = await activeOperators(ctx.em, { userIds: [approval.approvedBy] });
  if (!approver?.roles.includes('owner')) throw forbidden({ needs: ['owner'] });
}

/** Set the approved change, as Admin › Services would, and answer with the fields after it. */
export async function applyProposal(
  ctx: Ctx,
  given: Record<string, ServiceSetting>,
): Promise<HostSettings> {
  await checkProposal(ctx, given);
  await requireOwnerApproval(ctx);
  await setFields(ctx, allowList(ctx).service, given);
  return readHostFields(ctx);
}

/** Fields that say where a service sends its secrets, and how: changing one moves the secret. */
const WHERE = ['host', 'server', 'port', 'security'];
/** A value as the approver reads it: quoted and escaped, and cut at 200 characters. */
const shown = (value: string) =>
  JSON.stringify(value.length > 200 ? `${value.slice(0, 200)}…` : value);

/**
 * What approving it changes, field by field: a plain value as it was and as it becomes, or a
 * secret's reference. When it moves where the service connects while a saved secret stays, it says
 * that secret will be sent to the new server, and without encryption when security becomes none.
 */
export const describeProposal: Describe<typeof proposeHostSettings> = async ({ body }, ctx) => {
  const { service } = allowList(ctx);
  const row = (await serviceRows(ctx)).items.find((s) => s.key === service);
  const now = new Map((row?.fields ?? []).map((f) => [f.key, f]));
  const effects = Object.entries(body.fields).map(([field, value]) => {
    if (typeof value !== 'string')
      return ctx.t('host.effects.reference', { service, field, ref: shown(value.ref) });
    const was = now.get(field)?.value;
    return was
      ? ctx.t('host.effects.plain', { service, field, was: shown(was), value: shown(value) })
      : ctx.t('host.effects.plainNew', { service, field, value: shown(value) });
  });
  const proposed = (field: string) => {
    const value = body.fields[field];
    return typeof value === 'string' ? value : now.get(field)?.value;
  };
  const moves = WHERE.some((f) => {
    const value = body.fields[f];
    return typeof value === 'string' && value !== now.get(f)?.value;
  });
  const kept = [...now.values()].filter((f) => f.secret && f.set && !(f.key in body.fields));
  for (const secret of moves ? kept : []) {
    const server = proposed('host') || proposed('server');
    const values = { service, field: secret.key, server: shown(server ?? '') };
    const plain = proposed('security') === 'none' ? 'Unencrypted' : '';
    // With no server field, the line names the new settings instead of an empty server.
    effects.push(ctx.t(`host.effects.secretMoves${server ? '' : 'Settings'}${plain}`, values));
  }
  return { effects, undo: null };
};
