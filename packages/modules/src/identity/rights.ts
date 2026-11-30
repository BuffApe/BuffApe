import type { Right } from '@buffcore/contracts/identity';
import {
  type Actor,
  type App,
  type Ctx,
  hookPoint,
  RIGHTS_CHECK,
  type RightsCheck,
  registry,
  type Subject,
  systemFlowAccount,
} from '@buffcore/server';
import { lockLiveAccount } from './lookups.ts';
import { identityOptions } from './options.ts';

/**
 * Rights in an account (W9, IDENTITY_ACCESS.md). A role is a set of action keys: Owner holds every
 * one; the product declares the other presets (`accountRoles`), and an account may change them or
 * add its own (`accounts.roles`). A member holds their role on the whole account, plus single
 * rights (`account_members.rights`): an action or a role, on the account or on one part of it. A
 * person alone in an account holds every right. The pipeline asks `holdsRight` on every call to a
 * route that acts on a part of an account (`part`), at every door.
 */

/** The role that holds every right, in every account; it can't be changed. */
export const OWNER = 'owner';

/** A part of an account a package owns (BuffApe's `project`): how to find its account. */
export interface PartDef {
  description: string;
  /** The account the part with this ID is in; null when there is none. */
  accountOf: (ctx: Ctx, id: string) => Promise<string | null>;
  /** The account's parts of this type, by name, for "Who can do what" to offer; none without it. */
  list?: (ctx: Ctx, accountId: string) => Promise<{ id: string; title: string }[]>;
  /** Move the part's own rows using ctx.em, in identity's transaction; absent means immovable. */
  moveTo?: (ctx: Ctx, move: { id: string; toAccountId: string }) => Promise<void>;
  /** Read-only eligibility check, run before an offer and again before moving. Throw to refuse. */
  checkMove?: (ctx: Ctx, id: string) => Promise<void>;
}

/**
 * The parts of an account packages declare, by type: `contributes: [parts.add({ project: {
 * description, accountOf } })]`. The account itself is the part `account`, always there.
 */
export const parts = registry<PartDef>('identity.parts', {
  check: (part, type) => {
    if (type === 'account') return 'the account is a part already';
    if (!/^[a-z][a-z0-9_]*$/.test(type)) return 'name it in lower case, e.g. "project"';
    return part.description ? undefined : 'describe it';
  },
});

/**
 * The person a machine's actor acts for, answered by the package that signed it in (`connect`: an
 * API key's operator). An MCP client's actor is its operator already.
 */
export const actsFor = hookPoint<(ctx: Ctx, actor: Actor) => Promise<string | null>>(
  'identity.actsFor',
  'first',
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whose rights a call uses: a member's or an operator's own, an API key's operator; else none. */
async function personOf(ctx: Ctx, actor: Actor): Promise<string | null> {
  if (actor.preview) return null;
  if (actor.kind === 'member' || actor.kind === 'operator') return actor.id;
  if (actor.kind === 'client') return actsFor.call(ctx.app, ctx, actor);
  // An agent holds no right yet, nor does a kind a package adds: neither is a person.
  return null;
}

/** The account a part is in: the account itself, or what its package says. */
export async function accountOfPart(ctx: Ctx, part: Subject): Promise<string | null> {
  const accounts = rightsReads.get(ctx)?.partAccounts;
  const known = accounts?.get(part);
  if (known) return known;
  const reading = resolvePartAccount(ctx, part);
  accounts?.set(part, reading);
  return reading;
}

async function resolvePartAccount(ctx: Ctx, part: Subject): Promise<string | null> {
  const accountId =
    part.type === 'account'
      ? part.id
      : await (parts.entries(ctx.app).get(part.type)?.accountOf(ctx, part.id) ?? null);
  return accountId && UUID.test(accountId) ? accountId : null;
}

/** Every action a right can give, including route keys declared in account role presets. */
export function rightActions(app: App): string[] {
  const configured = new Set(Object.values(identityOptions(app).accountRoles).flat());
  return [...app.composition.actions.values()]
    .filter(
      (f) =>
        f.route.part || f.route.flow === true || MEMBER_RIGHTS.has(f.key) || configured.has(f.key),
    )
    .map((f) => f.key);
}

// These actions resolve their scope from the body or stored invitation in their shared services.
export const MEMBER_RIGHTS = new Set([
  'identity.invite_member',
  'identity.revoke_invite',
  'identity.remove_part_rights',
]);

/** The roles in force in an account: the presets, with the account's changes and its own. */
export function rolesIn(app: App, own: Readonly<Record<string, readonly string[]>>) {
  return new Map<string, readonly string[]>(
    Object.entries({ ...identityOptions(app).accountRoles, ...own }),
  );
}

/** Whether `given` (a role's key or an action's) gives the action `key`. */
const gives = (roles: ReadonlyMap<string, readonly string[]>, key: string) => (given: string) =>
  given !== '' && (given === key || given === OWNER || (roles.get(given)?.includes(key) ?? false));

export const samePart = (a: Subject, b: Subject) => a.type === b.type && a.id === b.id;

/** A membership as the rights checks read it: its role and rights, its account's roles and size. */
export interface Holding {
  account_id: string;
  role: string;
  rights: readonly Right[];
  roles: Readonly<Record<string, readonly string[]>>;
  members: number;
  default_account_id?: string;
}

// Only the contexts created for one /v1/me read reuse its membership and part lookups.
const rightsReads = new WeakMap<
  Ctx,
  { held: Holding; partAccounts: Map<Subject, Promise<string | null>> }
>();

export function withHolding(ctx: Ctx, held: Holding): Ctx {
  const scoped = { ...ctx };
  rightsReads.set(scoped, { held, partAccounts: new Map() });
  return scoped;
}

/** A person's memberships, with their account's roles and size, in live accounts. */
const HOLDING = `m.account_id, m.role, m.rights, a.roles,
    (select count(*) from account_members o where o.account_id = m.account_id)::int as members`;
const LIVE_MEMBERSHIPS = `from account_members m join accounts a on a.id = m.account_id
  where m.user_id = ? and a.deleted_at is null`;

// Match the session's first membership with a role, including its primary account during deletion.
const DEFAULT_ACCOUNT = `(select d.account_id from account_members d
    where d.user_id = m.user_id and d.role <> ''
    order by d.is_primary desc, d.created_at asc, d.id asc limit 1) as default_account_id`;

type Given = Pick<Holding, 'role' | 'rights' | 'roles'> & { members?: number };

/** Whether a membership gives the action `key` on `part`: alone, its role, or a right there. */
export function holdsIn(app: App, held: Given, key: string, part: Subject): boolean {
  if (held.members === 1) return true;
  const holds = gives(rolesIn(app, held.roles), key);
  return (
    holds(held.role) ||
    held.rights.some((r) => (!r.part || samePart(r.part, part)) && holds(r.gives))
  );
}

/**
 * Whether the caller holds the right to the action `key` on `part` (identity's answer to the
 * pipeline's `identity.rights`): a system flow within its scope, the unbound system always; a
 * person who is a member of the part's account
 * through their role, or a right on the whole account or on that part; a person alone in the
 * account always. A part with no account, or nobody behind the call, holds none. A member's call
 * counts only in the accounts it carries (`carries`): all of theirs in a session, the grant's or
 * key's one through a door (the user door).
 */
export const holdsRight: RightsCheck = async (ctx, key, part, memberDoorDefault) => {
  const actor = ctx.actor;
  if (actor?.kind === 'system') {
    if (actor.accountId === undefined && !ctx.flow) return true;
    const accountId = systemFlowAccount(ctx, key);
    return (
      accountId !== undefined &&
      (await lockLiveAccount(ctx.em, accountId)) &&
      (await accountOfPart(ctx, part)) === accountId
    );
  }
  const person = actor ? await personOf(ctx, actor) : null;
  const accountId = person && UUID.test(person) ? await accountOfPart(ctx, part) : null;
  if (!person || !accountId) return false;
  if (actor?.kind === 'member' && !carries(actor, accountId)) return false;
  const checkDefault =
    memberDoorDefault === true &&
    part.type === 'account' &&
    actor?.kind === 'member' &&
    actor.via !== undefined;
  const cached = rightsReads.get(ctx)?.held;
  const held =
    !checkDefault && cached?.account_id === accountId
      ? cached
      : await holdingOf(ctx, person, accountId, checkDefault);
  return held ? held.default_account_id === accountId || holdsIn(ctx.app, held, key, part) : false;
};

/**
 * Whether a member's call carries this account: as a member with a role (`accountIds`), or with
 * single rights only (`rightsOnlyAccountIds`), which only the rights checks read.
 */
export const carries = (actor: Actor, accountId: string) =>
  Boolean(actor.accountIds?.includes(accountId) || actor.rightsOnlyAccountIds?.includes(accountId));

/** A person's membership in one live account, as the rights checks read it; null without one. */
export async function holdingOf(ctx: Ctx, userId: string, accountId: string, checkDefault = false) {
  const columns = checkDefault ? `${HOLDING}, ${DEFAULT_ACCOUNT}` : HOLDING;
  const [held] = await ctx.em.execute<Holding[]>(
    `select ${columns} ${LIVE_MEMBERSHIPS} and m.account_id = ?`,
    [userId, accountId],
  );
  return held ?? null;
}

/**
 * Every action a role and rights give on `part`, with the account's roles: the role's, and rights
 * there or on the whole account. A membership alone in its account (`members: 1`) gives every one.
 */
export const actionsOn = (app: App, given: Given, part: Subject): Set<string> =>
  new Set(rightActions(app).filter((key) => holdsIn(app, given, key, part)));

/** Load the signed-in person's live memberships in one read for `/v1/me`. */
export const holdingsOf = (ctx: Ctx, userId: string) =>
  ctx.em.execute<Holding[]>(`select ${HOLDING} ${LIVE_MEMBERSHIPS}`, [userId]);

/** Identity's answer to the pipeline's rights step. */
export const rightsStep = hookPoint<RightsCheck>(RIGHTS_CHECK, 'first');
