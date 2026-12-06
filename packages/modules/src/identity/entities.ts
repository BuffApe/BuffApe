import type { Right } from '@buffcore/contracts/identity';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';
import { AccountInvite } from './account-invite-entity.ts';
import { PartOffer } from './part-offer-entity.ts';
import { SignInDevice } from './sign-in-device-entity.ts';

/**
 * People and access. `users` and the `auth_*` tables follow the sign-in library's schema
 * (Better Auth; the test checks they match); the rest are BuffCore's.
 */

/**
 * The trigram indexes of migration 0002-search (they serve `matchText`), declared here so the
 * migration generator knows them. `email` is citext, so its index is on the text form.
 */
const trigramIndex = (table: string, column: string, on = `"${column}"`) => {
  const name = `${table}_${column}_trgm_index`;
  return {
    name,
    expression: `create index "${name}" on "${table}" using gin (${on} gin_trgm_ops)`,
  };
};

export const User = defineEntity({
  name: 'User',
  tableName: 'users',
  indexes: [trigramIndex('users', 'name'), trigramIndex('users', 'email', '("email"::text)')],
  properties: {
    id: primaryId(),
    name: p.text(),
    email: p.text().columnType('citext').unique(),
    emailVerified: p.boolean(),
    image: p.text().nullable(),
    twoFactorEnabled: p.boolean().nullable(),
    locale: p.text().nullable(),
    /** Seed provenance. Credentials and sessions are kept in the auth tables. */
    signInMethod: p.text().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    updatedAt: p
      .datetime()
      .onCreate(() => new Date())
      .onUpdate(() => new Date()),
  },
});
markSensitive('User', { name: 'contact', email: 'contact', image: 'contact' });

export const AuthSession = defineEntity({
  name: 'AuthSession',
  tableName: 'auth_sessions',
  properties: {
    id: primaryId(),
    expiresAt: p.datetime(),
    token: p.text().unique(),
    createdAt: p.datetime(),
    updatedAt: p.datetime(),
    ipAddress: p.text().nullable(),
    userAgent: p.text().nullable(),
    userId: p.uuid().index(),
    /** BuffCore's: an operator's sign-in that waits for a passkey while they're required (`passkeys.ts`). */
    passkeyNeeded: p.boolean().nullable(),
    /** BuffCore's: the member's known device this sign-in is on (`new-device.ts`), if any. */
    deviceId: p.uuid().nullable().index(),
  },
});

export const AuthAccount = defineEntity({
  name: 'AuthAccount',
  tableName: 'auth_accounts',
  properties: {
    id: primaryId(),
    accountId: p.text(),
    providerId: p.text(),
    userId: p.uuid().index(),
    accessToken: p.text().nullable(),
    refreshToken: p.text().nullable(),
    idToken: p.text().nullable(),
    accessTokenExpiresAt: p.datetime().nullable(),
    refreshTokenExpiresAt: p.datetime().nullable(),
    scope: p.text().nullable(),
    password: p.text().nullable(),
    createdAt: p.datetime(),
    updatedAt: p.datetime(),
  },
});

export const AuthVerification = defineEntity({
  name: 'AuthVerification',
  tableName: 'auth_verifications',
  properties: {
    id: primaryId(),
    identifier: p.text().index(),
    value: p.text(),
    expiresAt: p.datetime(),
    createdAt: p.datetime(),
    updatedAt: p.datetime(),
  },
});

export const AuthTwoFactor = defineEntity({
  name: 'AuthTwoFactor',
  tableName: 'auth_two_factors',
  properties: {
    id: primaryId(),
    secret: p.text().index(),
    backupCodes: p.text(),
    userId: p.uuid().index(),
    verified: p.boolean().nullable(),
    failedVerificationCount: p.integer().nullable(),
    lockedUntil: p.datetime().nullable(),
  },
});

/**
 * Operators' passkeys (the sign-in library's fields, `passkeys.ts`): a public key and its counter,
 * never a secret; the private key stays on the operator's device.
 */
export const AuthPasskey = defineEntity({
  name: 'AuthPasskey',
  tableName: 'auth_passkeys',
  properties: {
    id: primaryId(),
    name: p.text().nullable(),
    publicKey: p.text(),
    userId: p.uuid().index(),
    credentialId: p.text().unique(),
    counter: p.integer(),
    deviceType: p.text(),
    backedUp: p.boolean(),
    transports: p.text().nullable(),
    createdAt: p.datetime().nullable(),
    aaguid: p.text().nullable(),
    /** BuffCore's: when it last opened a sign-in (the session's start). */
    lastUsedAt: p.datetime().nullable(),
  },
});

/** Staff with roles. Two-step sign-in is required before any admin route works. */
export const Operator = defineEntity({
  name: 'Operator',
  tableName: 'operators',
  properties: {
    userId: p.uuid().primary(),
    roles: p.array(),
    status: p.enum(['active', 'disabled'] as const).default('active'),
    lastActiveAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});

/** The ownership unit: a household, a company or one person. Products relabel it. */
export const Account = defineEntity({
  name: 'Account',
  tableName: 'accounts',
  indexes: [trigramIndex('accounts', 'display_id')],
  properties: {
    id: primaryId(),
    displayId: p.text().unique(),
    kind: p.text(),
    timeZone: p.text().nullable(),
    defaultLocale: p.text().nullable(),
    signupSource: p.text().nullable(),
    signupRefCode: p.text().nullable(),
    deletedAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    /**
     * The account's own roles (W9): a preset it changed, or a role it made, by key, each with the
     * action keys it gives. The product's presets apply where it has none.
     */
    roles: p
      .json<Record<string, string[]>>()
      .defaultRaw("'{}'")
      .onCreate(() => ({})),
  },
});

export const AccountMember = defineEntity({
  name: 'AccountMember',
  tableName: 'account_members',
  uniques: [{ properties: ['accountId', 'userId'] }],
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    userId: p.uuid().index(),
    /** Their account role; empty means only single rights, with no account role. */
    role: p.text(),
    isPrimary: p.boolean().default(false),
    createdAt: p.datetime().onCreate(() => new Date()),
    /** The single rights they hold besides their role (`Right`, `@buffcore/contracts/identity`). */
    rights: p
      .json<Right[]>()
      .defaultRaw("'[]'")
      .onCreate(() => []),
  },
});

/** Codes are stored hashed and shown once. */
export const InviteCode = defineEntity({
  name: 'InviteCode',
  tableName: 'invite_codes',
  properties: {
    id: primaryId(),
    codeHash: p.text().unique(),
    createdBy: p.uuid(),
    usesLeft: p.integer(),
    expiresAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});

export const identityEntities = [
  User,
  AuthSession,
  AuthAccount,
  AuthVerification,
  AuthTwoFactor,
  AuthPasskey,
  Operator,
  Account,
  AccountMember,
  InviteCode,
  AccountInvite,
  PartOffer,
  SignInDevice,
];
