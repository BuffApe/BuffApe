import { type RouteDef, zId } from '@buffcore/contracts';
import { actsAsMachine, isAddedKind } from './actor-kinds.ts';
import { AppError } from './errors.ts';
import { systemFlowAccount } from './flow-context.ts';
import type { Actor, AuditEntry, BoundRoute, Ctx, Subject } from './module.ts';
import { entriesOf } from './registry.ts';

/** Who may call a route, and which calls are audited (IDENTITY_ACCESS.md, CONNECT.md). */

/**
 * A machine door (an API key, an MCP client) or an agent: it reaches only routes a module offers
 * (`mcp: true`). A person, in the console or the app, never comes through a door.
 */
export const throughDoor = (actor: Actor | null): boolean =>
  actor !== null && (actor.via !== undefined || actor.kind === 'client' || actor.kind === 'agent');

/**
 * Owner may do everything; other operators, and their API keys (`client`), need one of the route's
 * roles. A preview reads, and writes only where a route opts in (`preview: true`); never an admin
 * route. A kind a package adds reaches only routes that name it (their `actors`), and never one
 * with roles. A machine door or an agent reaches only offered
 * routes, and only when the product lets out (`allowOut`, `connect.allowOut`) every sensitive kind
 * the route `carries`. An agent has no roles: its code names its tools. A route that acts on a
 * part of an account then needs the right there (`checkRights`), and every call to an action meets
 * its rule (`doors.ts`).
 */
export function checkAccess(
  def: RouteDef,
  actor: Actor | null,
  allowOut: readonly string[] = [],
): void {
  checkIntake(def, actor);
  const closedWrite = def.method !== 'GET' && !def.preview;
  if (actor?.preview && (def.roles || closedWrite)) throw new AppError('forbidden');
  if (throughDoor(actor)) checkDoor(def, allowOut);
  if (def.access === 'public') return;
  if (!actor) throw new AppError('unauthenticated');
  if (def.actorsOnly && !def.actors?.includes(actor.kind)) throw new AppError('forbidden');
  if (isAddedKind(actor)) {
    if (def.roles || !def.actors?.includes(actor.kind)) throw new AppError('forbidden');
    return;
  }
  if (!def.roles || actor.kind === 'agent') return;
  if (actor.needsTwoFactor) throw new AppError('two_factor_required');
  const roles = actor.kind === 'operator' || actor.kind === 'client' ? (actor.roles ?? []) : [];
  if (!roles.includes('owner') && !def.roles.some((r) => roles.includes(r))) {
    throw new AppError('forbidden', { needs: def.roles });
  }
}

/** Intake credentials remain confined even through runAction, approval replay and public reads. */
function checkIntake(def: RouteDef, actor: Actor | null): void {
  if (
    (actor?.intakeOf !== undefined && !def.intake) ||
    (def.intake && isAddedKind(actor) && actor?.intakeOf === undefined)
  ) {
    throw new AppError('forbidden');
  }
}

/** The door rules: offered to machines, and carrying nothing the product keeps in. */
function checkDoor(def: RouteDef, allowOut: readonly string[]): void {
  if (!def.mcp) throw new AppError('forbidden', { offered: false });
  const kept = (def.carries ?? []).filter((kind) => !allowOut.includes(kind));
  if (kept.length > 0) throw new AppError('forbidden', { carries: kept });
}

/**
 * Whether the caller holds the right to run the action `key` on a part of an account (its role
 * there, or a right given to them on the account or that part). Identity answers it, as
 * `identity.rights`; the pipeline reads identity's answer and no other.
 */
export type RightsCheck = (
  ctx: Ctx,
  key: string,
  part: Subject,
  memberDoorDefault?: true,
) => Promise<boolean>;

/** The hook point the rights step is read from: identity's own answer. */
export const RIGHTS_CHECK = 'identity.rights';

/** The part a route acts on, from its path parameter (`part: { type, param }`); else undefined. */
export function partOf(def: RouteDef, params: unknown): Subject | undefined {
  if (!def.part) return undefined;
  const id = (params as Record<string, unknown> | undefined)?.[def.part.param];
  return typeof id === 'string' && id !== '' ? { type: def.part.type, id } : undefined;
}

/**
 * The rights step, after `checkAccess`: a route that acts on a part of an account (`part`) needs
 * the caller to hold the right to its key there. A route without a part needs the right on the
 * selected or credential-bound account when it differs from the member's default. Public and
 * person routes skip this implicit check. Either refusal is `forbidden` with `{ right }`.
 */
export async function checkRights(
  ctx: Ctx,
  key: string,
  def: RouteDef,
  part: Subject | undefined,
): Promise<void> {
  let named = part;
  let memberDoorDefault: true | undefined;
  if (ctx.actor?.kind === 'system' && ctx.actor.accountId !== undefined) {
    const accountId = systemFlowAccount(ctx, key);
    if (!accountId || !def.flow || def.person || def.roles || def.intake) {
      throw new AppError('forbidden', { right: key });
    }
    if (!def.part) named = { type: 'account', id: accountId };
  } else if (!def.part) {
    if (def.access === 'public' || def.person) return;
    const actor = ctx.actor;
    const memberDoor = actor?.kind === 'member' && actor.via !== undefined;
    const accountId = actor?.actingAccountId ?? (memberDoor ? actor.accountIds?.[0] : undefined);
    if (!accountId || (!memberDoor && accountId === actor?.accountIds?.[0])) return;
    named = { type: 'account', id: accountId };
    memberDoorDefault = memberDoor ? true : undefined;
  }
  if (def.part && part?.type !== def.part.type) named = undefined;
  if (!named || !(await hasRight(ctx, key, named, memberDoorDefault))) {
    throw new AppError('forbidden', { right: key });
  }
}

export async function hasRight(
  ctx: Ctx,
  key: string,
  part: Subject,
  memberDoorDefault?: true,
): Promise<boolean> {
  const held = entriesOf(ctx.app, RIGHTS_CHECK).get('identity') as RightsCheck | undefined;
  return held ? held(ctx, key, part, memberDoorDefault) : false;
}

/**
 * The access check every door's call meets, before its rule (CONNECT.md): the door rules and
 * roles (`checkAccess`), then the right on the part of an account the route acts on, read from its
 * checked input (`checkRights`). `allowOut` as `checkAccess` takes it.
 */
/** An intake actor reaches only its own extension's actions (`intakeOf` against the key's module). */
export const outsideIntake = (actor: Actor | null, key: string): boolean =>
  actor?.intakeOf !== undefined && key.split('.')[0] !== actor.intakeOf;

export async function checkCall(
  ctx: Ctx,
  key: string,
  def: RouteDef,
  params: unknown,
  allowOut: readonly string[],
): Promise<void> {
  if (outsideIntake(ctx.actor, key)) throw new AppError('forbidden');
  checkAccess(def, ctx.actor, allowOut);
  await checkRights(ctx, key, def, partOf(def, params));
}

/**
 * Operator writes, every write by a machine (through a door, or an added kind not read as people)
 * or an agent, a call a person approved, and named sensitive reads are recorded. Routine machine
 * calls may omit the automatic row on success only; explicit audit entries are unchanged.
 */
export function isAudited(
  def: RouteDef,
  ctx: Pick<Ctx, 'app' | 'actor' | 'approval'>,
  result: AuditEntry['result'] = 'ok',
): boolean {
  if (def.audit === 'none-for-machines' && actsAsMachine(ctx.app, ctx.actor)) {
    return result !== 'ok';
  }
  return (
    def.audit === 'sensitive-read' ||
    ctx.approval !== undefined ||
    (def.method !== 'GET' && (Boolean(def.roles) || actsAsMachine(ctx.app, ctx.actor)))
  );
}

/** A refreshed read's key and window (`auditOnce`), as the audit module reads it. */
export interface AuditOnceMark {
  key: string;
  seconds: number;
}

/** Only the pipeline marks an entry (`markOnce`): a package's own `server.audit` call can't. */
const marks = new WeakMap<AuditEntry, AuditOnceMark>();

/** The `once` mark the pipeline gave this entry, if any: the audit module dedups only these. */
export const auditOnceFor = (entry: AuditEntry): AuditOnceMark | undefined => marks.get(entry);

/**
 * The automatic success entry of a refreshed `sensitive-read` (`auditOnce`), marked with its key
 * and window. Unmarked (a row every time) in a flow, for an approved run, for a machine (through a
 * door or a credential, or an added kind not read as people), or when the key can't be read.
 */
export function markOnce(
  entry: AuditEntry,
  found: Pick<BoundRoute, 'route' | 'auditOnce'>,
  ctx: Ctx,
  request: Parameters<BoundRoute['handler']>[0],
  result: unknown,
): AuditEntry {
  const once = found.auditOnce;
  const machine = ctx.actor?.via !== undefined || actsAsMachine(ctx.app, ctx.actor);
  const plain = ctx.flow || ctx.approval || machine;
  if (!once || plain || found.route.audit !== 'sensitive-read') return entry;
  try {
    const key = once.key(result, request, ctx);
    if (typeof key === 'string' && key !== '') {
      marks.set(entry, { key, seconds: once.seconds ?? 300 });
    }
  } catch {
    // A key that can't be read: the row is written as always.
  }
  return entry;
}

/**
 * The account the caller acts for: the account bound to an added kind or system flow, or the
 * selected account if the server validated a member's choice. Defaults to the first membership.
 */
export function callerAccountId(ctx: { actor: Actor | null }): string | undefined {
  const actor = ctx.actor;
  if (actor?.kind === 'system' && actor.accountId !== undefined) return actor.accountId;
  if (isAddedKind(actor)) return actor?.accountId;
  return actor?.actingAccountId ?? actor?.accountIds?.[0];
}

/** An account named explicitly in a route's path. */
export function pathAccountId(params: unknown): string | undefined {
  const id = (params as { accountId?: unknown } | undefined)?.accountId;
  return typeof id === 'string' && zId.safeParse(id).success ? id : undefined;
}

/** The door and the credential a call came through, for its audit row: `mcp:<client>`, `api-key:<key>`. */
export function viaOf(actor: Actor | null): string | undefined {
  if (!actor?.via) return undefined;
  return actor.credentialId ? `${actor.via}:${actor.credentialId}` : actor.via;
}

/** A refused or failed call's audit result. */
export const failedResult = (status: number) =>
  status === 401 || status === 403 ? ('denied' as const) : ('error' as const);

/** A flow keeps a reference only when the route has one path parameter, a UUID named `id` or ending `Id`. */
export function routeAuditObject(
  params: unknown,
  flow: boolean,
): Pick<AuditEntry, 'objectType' | 'objectId'> {
  const entries = Object.entries((params ?? {}) as Record<string, unknown>);
  const [name, value] = entries[0] ?? [];
  if (!name) return {};
  if (flow && (entries.length > 1 || !/^(id|.+Id)$/.test(name) || !zId.safeParse(value).success)) {
    return {};
  }
  return { objectType: name.replace(/Id$/, ''), objectId: String(value) };
}

/**
 * One audit row for a call to the route with this key (`<package>.<name>`): the object it acts
 * on, the door it came through, and who approved it if it ran with approval.
 */
export function auditEntry(
  key: string,
  ctx: Pick<Ctx, 'actor' | 'approval' | 'flow'>,
  params: unknown,
  result: AuditEntry['result'],
  detail?: Record<string, unknown>,
): AuditEntry {
  const via = ctx.flow ? `flow:${ctx.flow.flowId}` : viaOf(ctx.actor);
  const approval = ctx.approval && {
    approval: ctx.approval.itemId,
    approvedBy: ctx.approval.approvedBy,
  };
  const accountId = ctx.flow ? undefined : (pathAccountId(params) ?? ctx.actor?.actingAccountId);
  const said =
    approval || detail || accountId
      ? { ...(accountId ? { accountId } : {}), ...approval, ...detail }
      : undefined;
  return {
    action: key,
    ...routeAuditObject(params, ctx.flow !== undefined),
    result,
    ...(via ? { via } : {}),
    ...(said ? { detail: said } : {}),
  };
}
