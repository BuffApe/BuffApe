import { z } from 'zod';
import { cursorQuery, ok, page, zId, zLocale } from '../common.ts';
import { route } from '../route.ts';
import { RightPart } from './identity-rights.ts';

export * from './identity-member-sign-in.ts';
export * from './identity-members.ts';
export * from './identity-outside.ts';
export * from './identity-parts.ts';
export * from './identity-passkeys.ts';
export * from './identity-rights.ts';
export * from './identity-sign-in.ts';

export const Me = z.object({
  user: z.object({
    id: zId,
    name: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
    locale: z.string().nullable(),
    twoFactorEnabled: z.boolean(),
  }),
  operator: z
    .object({
      roles: z.array(z.string()),
      needsTwoFactor: z.boolean(),
      /** A rule in force names one of their roles among its approvers (an Owner approves every one). */
      approves: z.boolean().optional(),
      /**
       * Passkeys are required and this sign-in hasn't added or used one: the console shows only the
       * way to add one, and every admin route answers `two_factor_required` meanwhile.
       */
      passkeyNeeded: z.literal(true).optional(),
    })
    .nullable(),
  accounts: z.array(
    z.object({
      id: zId,
      displayId: z.string(),
      role: z.string(),
      isPrimary: z.boolean(),
      /** The actions they hold on the account itself (W9): their role's, and rights given there. */
      can: z.array(z.string()).optional(),
      /** Additional actions they hold on individual parts of this account. */
      partRights: z.array(z.object({ part: RightPart, can: z.array(z.string()) })).optional(),
      /** The app's route-access hints for this account and its individual parts. */
      effectiveCan: z
        .object({
          account: z.array(z.string()),
          parts: z.array(z.object({ part: RightPart, can: z.array(z.string()) })),
        })
        .optional(),
    }),
  ),
  /**
   * Only in a preview (the admin console's embedded app, which lists no accounts): the content set
   * whose drafts it shows and the test profile it acts for, so the app can show that profile.
   */
  preview: z
    .object({
      setId: zId.optional(),
      profile: z
        .object({
          id: zId,
          displayName: z.string(),
          locale: z.string(),
          settings: z.record(z.string(), z.unknown()),
        })
        .optional(),
    })
    .optional(),
});
export type Me = z.infer<typeof Me>;

export const getMe = route({
  method: 'GET',
  path: '/v1/me',
  person: true,
  query: z.object({ partType: RightPart.shape.type, partId: RightPart.shape.id }).partial(),
  response: Me,
  name: 'get_me',
  description:
    'Read the signed-in person, their operator roles and accounts, and any preview context. Use it to initialize the app or console session.',
  closedBecause: "A person's app session",
});

export const updateMe = route({
  method: 'PATCH',
  path: '/v1/me',
  person: true,
  body: z.object({
    name: z.string().trim().min(1).max(120).optional(),
    locale: zLocale.optional(),
  }),
  response: ok,
  name: 'update_me',
  description: "Change the signed-in person's name or language.",
  closedBecause: "A person's app session",
});

export const OperatorRow = z.object({
  userId: zId,
  name: z.string(),
  email: z.string(),
  roles: z.array(z.string()),
  status: z.enum(['active', 'disabled']),
  twoFactorEnabled: z.boolean(),
  lastActiveAt: z.iso.datetime().nullable(),
});

export const listOperators = route({
  method: 'GET',
  path: '/v1/admin/operators',
  response: z.object({
    items: z.array(OperatorRow),
    availableRoles: z.array(z.string()),
    /** How many passkeys each operator has, by user ID. */
    passkeyCounts: z.record(z.string(), z.number().int().min(0)),
  }),
  roles: ['owner'],
  name: 'list_operators',
  description: 'Operators, their roles, two-step sign-in status, passkeys and last activity.',
  closedBecause: "An operator's console action",
});

export const addOperator = route({
  method: 'POST',
  path: '/v1/admin/operators',
  body: z.object({ email: z.email(), roles: z.array(z.string().min(1)).min(1) }),
  response: ok,
  roles: ['owner'],
  name: 'add_operator',
  action: { risk: 'high', alwaysHuman: true },
  description: 'Make an existing user an operator with these roles.',
  closedBecause: "An operator's console action",
});

export const updateOperator = route({
  method: 'PATCH',
  path: '/v1/admin/operators/:userId',
  params: z.object({ userId: zId }),
  body: z.object({
    roles: z.array(z.string().min(1)).min(1).optional(),
    status: z.enum(['active', 'disabled']).optional(),
  }),
  response: ok,
  roles: ['owner'],
  name: 'update_operator',
  action: { risk: 'high', alwaysHuman: true },
  description: "Change an operator's roles, or disable them.",
  closedBecause: "An operator's console action",
});

export const createInviteCode = route({
  method: 'POST',
  path: '/v1/admin/invite-codes',
  body: z.object({
    uses: z.number().int().min(1).max(500).default(1),
    expiresInDays: z.number().int().min(1).max(365).default(30),
  }),
  response: z.object({ code: z.string(), expiresAt: z.iso.datetime() }),
  roles: ['owner'],
  name: 'create_invite_code',
  action: { risk: 'low' },
  description: 'Create an invite code for sign-up. The code is shown once.',
  closedBecause: "An operator's console action",
});

/** A row of the People search: who it is by display ID only, no personal details. */
export const AccountRow = z.object({
  id: zId,
  displayId: z.string(),
  kind: z.string(),
  createdAt: z.iso.datetime(),
  memberCount: z.number().int(),
});
export type AccountRow = z.infer<typeof AccountRow>;

export const searchAccounts = route({
  method: 'GET',
  path: '/v1/admin/accounts',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    q: z.string().trim().max(100).optional(),
  }),
  response: page(AccountRow),
  roles: ['owner'],
  name: 'list_accounts',
  description:
    'Find accounts by display ID, or by a member’s name or email (part of one is enough). Newest first; no q lists them all.',
  closedBecause: "An operator's console action",
});

export const AccountMemberRow = z.object({
  userId: zId,
  name: z.string(),
  email: z.string(),
  /** Whether they confirmed their address with the emailed code (People shows "Not confirmed"). */
  emailVerified: z.boolean(),
  role: z.string(),
  isPrimary: z.boolean(),
});

export const AccountDetail = AccountRow.omit({ memberCount: true }).extend({
  timeZone: z.string().nullable(),
  defaultLocale: z.string().nullable(),
  members: z.array(AccountMemberRow),
});
export type AccountDetail = z.infer<typeof AccountDetail>;

export const getAccount = route({
  method: 'GET',
  path: '/v1/admin/accounts/:accountId',
  params: z.object({ accountId: zId }),
  response: AccountDetail,
  roles: ['owner'],
  name: 'get_account',
  audit: 'sensitive-read',
  description: 'One account and its members (name, email, role). Opening it is an audited read.',
  closedBecause: "An operator's console action",
});

/**
 * People's safe action (v0.6): email a new code to a member who hasn't confirmed their address.
 * Invite codes are shown once and never emailed, so this is what "resend the invite" means.
 */
export const resendEmailCheck = route({
  method: 'POST',
  path: '/v1/admin/accounts/:accountId/members/:userId/email-check',
  params: z.object({ accountId: zId, userId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'resend_email_check',
  action: { risk: 'low', alwaysHuman: true },
  mcp: true,
  description:
    "Email a new 6-digit code to a member of this account who hasn't confirmed their address yet, in their language; an earlier code stops working. Refused (email_confirmed) once the address is confirmed.",
});
