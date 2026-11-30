import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';

// Rights in an account (W9, IDENTITY_ACCESS.md): a role is a set of action keys; the product
// declares the presets, an account's owner changes them for that account and gives each person a
// role and single rights, on the whole account or on one part of it. Each route acts on the
// account itself, so the caller needs its right there (an Owner, or a person alone, holds all).
// Only the list is offered to machines: changing rights is a person's, never a machine's.

/** A role's key: lower case, e.g. `builder`. `owner` holds every right and can't be changed. */
export const RoleKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .max(40);

/** A part of an account, as a package names it: `{ type: 'project', id }`. */
export const RightPart = z.object({
  type: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .max(40),
  id: z.string().min(1).max(100),
});

/**
 * A right one person holds: an action's key (`projects.go_live`) or a role's (everything it
 * gives), on the whole account, or with `part` on that part only.
 */
export const Right = z.object({ gives: z.string().min(1).max(120), part: RightPart.optional() });
export type Right = z.infer<typeof Right>;

export const AccountRole = z.object({
  key: z.string(),
  /** The action keys it gives. Owner gives every one. */
  actions: z.array(z.string()),
  /** One of the product's presets (Owner among them), rather than a role of this account's own. */
  preset: z.boolean(),
  /** This account changed it (a preset), or made it (its own). */
  edited: z.boolean(),
});
export type AccountRole = z.infer<typeof AccountRole>;

export const PersonRights = z.object({
  userId: zId,
  /** Their name, for a person reading (the console); a machine gets IDs only, names being contacts. */
  name: z.string().optional(),
  /** Empty when this person holds single rights only, with no account role. */
  role: z.string(),
  rights: z.array(Right),
});
export type PersonRights = z.infer<typeof PersonRights>;

export const AccountRights = z.object({
  /** Every action a right can give (those whose routes act on a part of an account), by title. */
  actions: z.array(z.object({ key: z.string(), title: z.string() })),
  roles: z.array(AccountRole),
  /** Each member, the first to join first: their role on the whole account and their rights. */
  people: z.array(PersonRights),
  /**
   * The account's parts a right can be given on, by name, from the packages that list them: for a
   * person reading; none to a machine (a part's name can be someone's words).
   */
  parts: z.array(RightPart.extend({ title: z.string() })),
});
export type AccountRights = z.infer<typeof AccountRights>;

const onAccount = { type: 'account', param: 'accountId' } as const;

export const listRights = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/rights',
  params: z.object({ accountId: zId }),
  response: AccountRights,
  part: onAccount,
  name: 'list_rights',
  mcp: true,
  description:
    "Who can do what in this account: the actions a right can give, its roles (each a set of action keys; Owner holds them all), each member's role and single rights, by user ID, on the account or on one part of it, and its parts by name.",
});

export const saveRole = route({
  method: 'PUT',
  path: '/v1/accounts/:accountId/roles/:role',
  params: z.object({ accountId: zId, role: RoleKey }),
  body: z.object({ actions: z.array(z.string().min(1).max(120)).max(500) }),
  response: ok,
  part: onAccount,
  name: 'save_role',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Set the actions a role gives in this account: one of the product's presets, changed for this account only, or a role of the account's own. Owner can't be changed.",
  closedBecause: "Rights are always a person's",
});

export const removeRole = route({
  method: 'DELETE',
  path: '/v1/accounts/:accountId/roles/:role',
  params: z.object({ accountId: zId, role: RoleKey }),
  response: ok,
  part: onAccount,
  name: 'remove_role',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Undo this account's change to a preset role (it gives the product's actions again), or remove a role of the account's own that nobody holds.",
  closedBecause: "Rights are always a person's",
});

export const setRights = route({
  method: 'PUT',
  path: '/v1/accounts/:accountId/members/:userId/rights',
  params: z.object({ accountId: zId, userId: zId }),
  body: z.object({ role: RoleKey.or(z.literal('')), rights: z.array(Right).max(200) }),
  response: ok,
  part: onAccount,
  name: 'set_rights',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Set one member's rights in this account: their role on the whole account, and the single rights they hold besides (an action or a role, on the account or on one part of it). The account keeps at least one Owner.",
  closedBecause: "Rights are always a person's",
});
