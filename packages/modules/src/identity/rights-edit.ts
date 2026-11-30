import type { AccountRights, Right } from '@buffcore/contracts/identity';
import { AppError, actionTitle, type Ctx, notFound, throughDoor } from '@buffcore/server';
import { Account, AccountMember } from './entities.ts';
import { givesOnlyHeld } from './invite-grant.ts';
import { findPeople } from './lookups.ts';
import { changed, lockAccount, notifyMembershipChange } from './membership-checks.ts';
import { onMembershipChanged } from './membership-points.ts';
import { identityOptions } from './options.ts';
import {
  accountOfPart,
  actionsOn,
  holdingOf,
  holdsRight,
  OWNER,
  parts,
  rightActions,
  rolesIn,
} from './rights.ts';

/**
 * An account's owner (whoever holds these actions' rights there) reads who can do what, changes
 * the account's roles, and sets each member's role and single rights (W9, IDENTITY_ACCESS.md).
 * Nobody changes more than they hold: a role whose actions, before and after, they hold; a person
 * holding no more than they do, Owner only by an Owner; and the role of the person whose own
 * account it is only by them (`own_account`).
 */

/** Owner holds every right; there is nothing to change. */
export const ownerFixed = new AppError({
  code: 'owner_role_fixed',
  status: 409,
  messageKey: 'identity.errors.ownerRoleFixed',
});

/** A role of the account's own that someone still holds can't go. */
export const roleInUse = new AppError({
  code: 'role_in_use',
  status: 409,
  messageKey: 'identity.errors.roleInUse',
});

/** An account keeps at least one Owner. */
export const accountOwnerNeeded = new AppError({
  code: 'account_owner_needed',
  status: 409,
  messageKey: 'identity.errors.accountOwnerNeeded',
});

/** The account a person signed up with (their primary one): nobody else removes or demotes them. */
export const ownAccount = new AppError({
  code: 'own_account',
  status: 409,
  messageKey: 'identity.errors.ownAccount',
});

/** Who changes rights as a person: null for the system, which holds every one. */
const changer = (ctx: Ctx) => (ctx.actor?.kind === 'system' ? null : (ctx.actor?.id ?? ''));

/**
 * Refuse a change of a role unless the caller holds, on the whole account, every action it gives
 * before and after (the system always may): changing a role changes what everyone holding it can
 * do. A key no right can give gives nothing, so it is not counted.
 */
async function changesOnlyHeld(ctx: Ctx, accountId: string, key: string, actions: string[]) {
  const who = changer(ctx);
  if (who === null) return;
  const held = await holdingOf(ctx, who, accountId);
  const mine = held ? actionsOn(ctx.app, held, { type: 'account', id: accountId }) : new Set();
  const known = new Set(rightActions(ctx.app));
  if (actions.some((action) => known.has(action) && !mine.has(action))) {
    throw new AppError('forbidden', { right: key });
  }
}

async function liveAccount(ctx: Ctx, accountId: string) {
  const account = await ctx.em.findOne(Account, { id: accountId, deletedAt: null });
  if (!account) throw notFound();
  return account;
}

/** The account's parts, by name, from each package that lists its own. */
async function partsOf(ctx: Ctx, accountId: string): Promise<AccountRights['parts']> {
  const listed = [...parts.entries(ctx.app)].map(async ([type, def]) =>
    (await (def.list?.(ctx, accountId) ?? [])).map((p) => ({ type, ...p })),
  );
  return (await Promise.all(listed)).flat();
}

/**
 * Who can do what in the account: its actions, its roles, each member's role and rights. A person
 * reading (the console) also gets the members' names and the parts' names; a machine door, IDs
 * only: names are contacts, and a part's name can be someone's words.
 */
export async function listRights(ctx: Ctx, accountId: string): Promise<AccountRights> {
  const account = await liveAccount(ctx, accountId);
  const members = await ctx.em.find(
    AccountMember,
    { accountId },
    { orderBy: { createdAt: 'asc' } },
  );
  const actions = rightActions(ctx.app);
  const presets = identityOptions(ctx.app).accountRoles;
  const roles = [...rolesIn(ctx.app, account.roles)].map(([key, gives]) => ({
    key,
    actions: [...gives],
    preset: Object.hasOwn(presets, key),
    edited: Object.hasOwn(account.roles, key),
  }));
  const person = !throughDoor(ctx.actor);
  const people = person
    ? await findPeople(
        ctx.em,
        members.map((m) => m.userId),
      )
    : [];
  const names = new Map(people.map((p) => [p.id, p.name]));
  return {
    actions: actions.map((key) => ({ key, title: actionTitle(ctx.t, key) })),
    roles: [{ key: OWNER, actions, preset: true, edited: false }, ...roles],
    people: members.map((m) => ({
      userId: m.userId,
      ...(person ? { name: names.get(m.userId) ?? '' } : {}),
      role: m.role,
      rights: m.rights,
    })),
    parts: person ? await partsOf(ctx, accountId) : [],
  };
}

/** The keys among `asked` that no right can give, for a refusal. */
function unknownActions(ctx: Ctx, asked: readonly string[]): string[] {
  const known = new Set(rightActions(ctx.app));
  return asked.filter((key) => !known.has(key));
}

/** Set the actions a role gives in this account: a preset changed here, or the account's own. */
export async function saveRole(ctx: Ctx, accountId: string, role: string, actions: string[]) {
  if (role === OWNER) throw ownerFixed;
  const unknown = unknownActions(ctx, actions);
  if (unknown.length > 0) throw new AppError('validation_failed', { unknownActions: unknown });
  await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const account = await lockAccount(tx, accountId);
    const before = rolesIn(ctx.app, account.roles).get(role) ?? [];
    await changesOnlyHeld(tx, accountId, 'identity.save_role', [...before, ...actions]);
    account.roles = { ...account.roles, [role]: [...new Set(actions)] };
    await roleChanged(tx, accountId, role, 'save_role');
  });
}

/** Undo the account's change to a preset, or remove a role of its own that nobody holds. */
export async function removeRole(ctx: Ctx, accountId: string, role: string) {
  if (role === OWNER) throw ownerFixed;
  await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const account = await lockAccount(tx, accountId);
    if (!Object.hasOwn(account.roles, role)) throw notFound();
    const presets = identityOptions(ctx.app).accountRoles;
    const preset = Object.hasOwn(presets, role) ? (presets[role] ?? []) : null;
    if (!preset) {
      const members = await em.find(AccountMember, { accountId });
      const held = members.some((m) => m.role === role || m.rights.some((r) => r.gives === role));
      if (held) throw roleInUse;
    }
    const before = account.roles[role] ?? [];
    await changesOnlyHeld(tx, accountId, 'identity.remove_role', [...before, ...(preset ?? [])]);
    const { [role]: _gone, ...rest } = account.roles;
    account.roles = rest;
    await roleChanged(tx, accountId, role, 'remove_role');
  });
}

async function roleChanged(
  ctx: Ctx,
  accountId: string,
  role: string,
  step: 'save_role' | 'remove_role',
) {
  await ctx.em.flush();
  if (!onMembershipChanged.answers(ctx.app).size) return;
  const members = await ctx.em.find(AccountMember, { accountId }, { refresh: true });
  for (const member of members) {
    if (member.role === role || member.rights.some(({ gives }) => gives === role)) {
      await notifyMembershipChange(ctx, { step, accountId, userId: member.userId });
    }
  }
}

/** What in a person's new rights doesn't hold here: unknown roles, actions or parts. */
export async function refusedRights(
  ctx: Ctx,
  accountId: string,
  role: string,
  rights: readonly Right[],
) {
  const account = await liveAccount(ctx, accountId);
  const roles = new Set([OWNER, ...rolesIn(ctx.app, account.roles).keys()]);
  const actions = new Set(rightActions(ctx.app));
  const unknown = [
    ...(role === '' || roles.has(role) ? [] : [role]),
    ...rights.map((r) => r.gives).filter((given) => !roles.has(given) && !actions.has(given)),
  ];
  const elsewhere: Right['part'][] = [];
  for (const { part } of rights) {
    const known = part && parts.entries(ctx.app).has(part.type);
    if (part && (!known || (await accountOfPart(ctx, part)) !== accountId)) elsewhere.push(part);
  }
  return { unknown: [...new Set(unknown)], elsewhere };
}

/** The same right given twice counts once. */
function once(rights: readonly Right[]): Right[] {
  const seen = new Set<string>();
  return rights.filter((r) => {
    const id = JSON.stringify([r.gives, r.part?.type ?? null, r.part?.id ?? null]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/**
 * Set one member's role on the whole account and their single rights: each a role or an action
 * the account has, on the account or on one of its parts, and all of it held by the caller there,
 * as is all the member holds now. The account keeps at least one Owner, and the person whose own
 * account it is keeps their role unless they change it.
 */
export async function setRights(
  ctx: Ctx,
  accountId: string,
  userId: string,
  input: { role: string; rights: Right[] },
) {
  return ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockAccount(tx, accountId);
    const right = { right: 'identity.set_rights' };
    if (!(await holdsRight(tx, 'identity.set_rights', { type: 'account', id: accountId }))) {
      throw new AppError('forbidden', right);
    }
    // Nobody gives more than they hold, Owner only from an Owner (the system holds everything).
    const giver = changer(ctx);
    if (giver !== null && !(await givesOnlyHeld(tx, accountId, giver, input))) {
      throw new AppError('forbidden', right);
    }
    await setRightsIn(tx, accountId, userId, input, giver);
  });
}

async function setRightsIn(
  ctx: Ctx,
  accountId: string,
  userId: string,
  input: { role: string; rights: Right[] },
  giver: string | null,
) {
  const { unknown, elsewhere } = await refusedRights(ctx, accountId, input.role, input.rights);
  if (unknown.length > 0 || elsewhere.length > 0) {
    throw new AppError('validation_failed', {
      ...(unknown.length ? { unknown } : {}),
      ...(elsewhere.length ? { parts: elsewhere } : {}),
    });
  }
  const member = await ctx.em.findOne(AccountMember, { accountId, userId }, { refresh: true });
  if (!member) throw notFound();
  if (giver !== null) {
    // Nor takes what they do not hold: an Owner is changed only by an Owner, more only by more.
    if (!(await givesOnlyHeld(ctx, accountId, giver, member))) {
      throw new AppError('forbidden', { right: 'identity.set_rights' });
    }
    if (member.isPrimary && userId !== giver && input.role !== member.role) throw ownAccount;
  }
  if (member.role === OWNER && input.role !== OWNER) {
    const owners = await ctx.em.count(AccountMember, { accountId, role: OWNER });
    if (owners === 1) throw accountOwnerNeeded;
  }
  member.role = input.role;
  member.rights = once(input.rights);
  await changed(ctx, { step: 'set_rights', accountId, userId });
}
