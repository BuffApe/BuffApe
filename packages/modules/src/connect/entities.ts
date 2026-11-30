import { API_KEY_KINDS } from '@buffcore/contracts/connect';
import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * API keys and gateway keys, one table (`api-keys.ts`). A key belongs to the operator who made it
 * and is kept only as its SHA-256 hash; `prefix` (its first characters) tells keys apart. An API
 * key's `roles` are a subset of its operator's; a gateway key has none. Revoking keeps the row.
 */
export const ApiKey = defineEntity({
  name: 'ApiKey',
  tableName: 'api_keys',
  properties: {
    id: primaryId(),
    kind: p.enum(API_KEY_KINDS),
    name: p.text(),
    prefix: p.text(),
    keyHash: p.text().unique(),
    operatorId: p.uuid(),
    roles: p.array(),
    createdAt: p.datetime().onCreate(() => new Date()),
    expiresAt: p.datetime(),
    lastUsedAt: p.datetime().nullable(),
    revokedAt: p.datetime().nullable(),
  },
});

/**
 * Machine keys (`machine-keys.ts`), a table of their own: each an account's, for the machines of
 * one of its parts (`partType`, `partId`), kept only as its SHA-256 hash. Revoking keeps the row.
 */
export const MachineKeyEntity = defineEntity({
  name: 'MachineKey',
  tableName: 'machine_keys',
  indexes: [{ properties: ['partType', 'partId'] }],
  properties: {
    id: primaryId(),
    name: p.text(),
    prefix: p.text(),
    keyHash: p.text().unique(),
    accountId: p.uuid().nullable(),
    extension: p.text().nullable(),
    partType: p.text(),
    partId: p.text(),
    createdAt: p.datetime().onCreate(() => new Date()),
    expiresAt: p.datetime(),
    lastUsedAt: p.datetime().nullable(),
    revokedAt: p.datetime().nullable(),
  },
});

/**
 * A member's API keys (`member-keys.ts`, the `user-door` feature), a table of their own: each
 * acts as its member (`userId`) in one account they belong to, kept only as its SHA-256 hash.
 * Revoking keeps the row; deleting the account deletes its keys.
 */
export const MemberKeyEntity = defineEntity({
  name: 'MemberKey',
  tableName: 'member_keys',
  indexes: [{ properties: ['userId', 'accountId'] }],
  properties: {
    id: primaryId(),
    name: p.text(),
    prefix: p.text(),
    keyHash: p.text().unique(),
    userId: p.uuid(),
    accountId: p.uuid().index(),
    createdAt: p.datetime().onCreate(() => new Date()),
    expiresAt: p.datetime(),
    lastUsedAt: p.datetime().nullable(),
    revokedAt: p.datetime().nullable(),
  },
});
