import { createHash, randomBytes } from 'node:crypto';
import {
  ChangeInviteInput,
  INVITE_MAX_DAYS,
  InviteMemberInput,
  type AccountInvite as InviteView,
  ResendInviteInput,
  type SentInvite,
} from '@buffcore/contracts/identity';
import type { InferEntity } from '@buffcore/db';
import { AppError, type Ctx, forbidden, notFound, type Subject } from '@buffcore/server';
import { AccountInvite } from './account-invite-entity.ts';
import { AccountMember, User } from './entities.ts';
import { type Grant, inviterHolds } from './invite-grant.ts';
import { requestedInvitePage, sendInviteMail } from './invite-mail.ts';
import {
  addAccountMember,
  auditChange,
  changed,
  invitingPerson,
  lockAccount,
  memberOf,
  person,
  requireInviteRight,
  requirePart,
  requireRevokeInviteRight,
} from './membership-checks.ts';
import { OWNER } from './rights.ts';
import { refusedRights } from './rights-edit.ts';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const invalid = () =>
  new AppError({
    code: 'invite_invalid',
    status: 409,
    messageKey: 'identity.errors.inviteInvalid',
  });
const conflict = () =>
  new AppError({
    code: 'already_member',
    status: 409,
    messageKey: 'identity.errors.alreadyMember',
  });

const toInvite = (v: InferEntity<typeof AccountInvite>): InviteView => ({
  id: v.id,
  accountId: v.accountId,
  invitedBy: v.invitedBy,
  email: v.inviteEmail,
  role: v.role ?? null,
  scope: v.scope ?? null,
  expiresAt: v.expiresAt.toISOString(),
  createdAt: v.createdAt.toISOString(),
  acceptedAt: v.acceptedAt?.toISOString() ?? null,
  revokedAt: v.revokedAt?.toISOString() ?? null,
});

const scopeOf = (scope: Grant['scope']) =>
  scope ? { ...scope, rights: [...new Set(scope.rights)] } : null;

/** The grant's rights, refused when a role, an action or the part isn't this account's. */
async function validateGrant(ctx: Ctx, accountId: string, { role, scope }: Grant) {
  const rights = scope?.rights.map((gives) => ({ gives, part: scope.part })) ?? [];
  const { unknown, elsewhere } = await refusedRights(ctx, accountId, role ?? '', rights);
  if (unknown.length || elsewhere.length) throw new AppError('validation_failed');
  return rights;
}

async function checkGrant(ctx: Ctx, accountId: string, invitedBy: string, grant: Grant) {
  if (!grant.role && !grant.scope) throw new AppError('validation_failed');
  await requireInviteRight(ctx, accountId, grant.role ? undefined : grant.scope?.part);
  await validateGrant(ctx, accountId, grant);
  if (!(await inviterHolds(ctx, accountId, invitedBy, grant))) throw forbidden();
}

async function sentInvite(
  ctx: Ctx,
  invite: InviteView,
  token: string,
  page: string | undefined,
): Promise<SentInvite> {
  const emailSent = await sendInviteMail(
    ctx,
    invite.email,
    token,
    new Date(invite.expiresAt),
    page,
  );
  return { ...invite, emailSent, ...(page ? { link: `${page}#${token}` } : {}) };
}

/**
 * A role needs account authority; a part-only invitation needs authority only there. The email
 * goes after the invitation is written, so a slow email service never holds the account's lock;
 * if it fails, the invitation stays pending for the inviter to revoke or send again.
 */
export async function inviteMember(
  ctx: Ctx,
  accountId: string,
  input: InviteMemberInput,
): Promise<SentInvite> {
  const invitedBy = invitingPerson(ctx, input?.link);
  const parsed = InviteMemberInput.safeParse(input);
  // The contract keeps the expiry in the future and within `INVITE_MAX_DAYS`.
  if (!parsed.success) throw new AppError('validation_failed');
  const body = parsed.data;
  const { invite, token, page } = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockAccount(tx, accountId);
    await checkGrant(tx, accountId, invitedBy, body);
    const existing = await em.findOne(User, { email: body.email });
    if (existing && (await em.count(AccountMember, { accountId, userId: existing.id })))
      throw conflict();
    const page = await requestedInvitePage(ctx, body.link);
    const token = randomBytes(32).toString('hex');
    const createdAt = new Date();
    const expiresAt = new Date(body.expiresAt);
    const validityMs = expiresAt.getTime() - createdAt.getTime();
    if (validityMs <= 0) throw new AppError('validation_failed');
    const row = em.create(AccountInvite, {
      accountId,
      invitedBy,
      inviteEmail: body.email.toLowerCase(),
      role: body.role ?? null,
      scope: scopeOf(body.scope),
      inviteTokenHash: hash(token),
      createdAt,
      expiresAt,
      validityMs,
    });
    await changed(tx, {
      step: 'invite_member',
      accountId,
      inviteId: row.id,
      ...(body.scope ? { part: body.scope.part } : {}),
    });
    return { invite: toInvite(row), token, page };
  });
  await auditChange(ctx, { step: 'invite_member', accountId, inviteId: invite.id });
  return sentInvite(ctx, invite, token, page);
}

/** Pending invitations, in the caller's account-wide scope or in one part they manage. */
export async function listAccountInvites(
  ctx: Ctx,
  accountId: string,
  part?: Subject,
  paging?: { cursor?: string; limit: number },
): Promise<InviteView[]> {
  person(ctx);
  if (part) await requirePart(ctx, accountId, part);
  await requireInviteRight(ctx, accountId, part);
  const rows = await ctx.em.find(
    AccountInvite,
    {
      accountId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
      ...(part ? { role: null, scope: { part } } : {}),
      ...(paging?.cursor ? { id: { $gt: paging.cursor } } : {}),
    },
    { orderBy: { id: 'asc' }, ...(paging ? { limit: paging.limit + 1 } : {}) },
  );
  return rows.map(toInvite);
}

/** Under the account lock, only the inviter or an Owner with the revoke right here. */
async function revocableInvite(ctx: Ctx, accountId: string, inviteId: string, userId: string) {
  await lockAccount(ctx, accountId);
  const self = await memberOf(ctx, accountId);
  const row = await ctx.em.findOne(AccountInvite, { id: inviteId, accountId }, { refresh: true });
  if (!row) throw notFound();
  if (row.invitedBy !== userId && self.role !== OWNER) throw forbidden();
  await requireRevokeInviteRight(ctx, accountId, row.role ? undefined : row.scope?.part);
  if (row.acceptedAt || row.revokedAt || row.expiresAt <= new Date()) throw invalid();
  return row;
}

export async function revokeInvite(ctx: Ctx, accountId: string, inviteId: string): Promise<void> {
  const userId = person(ctx);
  await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const row = await revocableInvite(tx, accountId, inviteId, userId);
    row.revokedAt = new Date();
    await changed(tx, { step: 'revoke_invite', accountId, inviteId });
  });
  await auditChange(ctx, { step: 'revoke_invite', accountId, inviteId });
}

export async function resendInvite(
  ctx: Ctx,
  accountId: string,
  inviteId: string,
  input: ResendInviteInput = {},
): Promise<SentInvite> {
  const userId = invitingPerson(ctx, input?.link);
  const parsed = ResendInviteInput.safeParse(input);
  if (!parsed.success) throw new AppError('validation_failed');
  const change = { step: 'resend_invite', accountId, inviteId } as const;
  const { invite, token, page } = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const row = await revocableInvite(tx, accountId, inviteId, userId);
    const page = await requestedInvitePage(ctx, parsed.data.link);
    const token = randomBytes(32).toString('hex');
    row.validityMs ??= Math.min(
      row.expiresAt.getTime() - row.createdAt.getTime(),
      INVITE_MAX_DAYS * 86_400_000,
    );
    row.expiresAt = new Date(Date.now() + row.validityMs);
    row.inviteTokenHash = hash(token);
    await changed(tx, change);
    return { invite: toInvite(row), token, page };
  });
  await auditChange(ctx, change);
  return sentInvite(ctx, invite, token, page);
}

export async function changeInvite(
  ctx: Ctx,
  accountId: string,
  inviteId: string,
  input: ChangeInviteInput,
): Promise<InviteView> {
  const userId = person(ctx);
  const parsed = ChangeInviteInput.safeParse(input);
  if (!parsed.success) throw new AppError('validation_failed');
  const { role, scope } = parsed.data;
  const change = { step: 'change_invite', accountId, inviteId } as const;
  const invite = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const row = await revocableInvite(tx, accountId, inviteId, userId);
    const grant = {
      role: (role === undefined ? row.role : role) ?? undefined,
      scope: (scope === undefined ? row.scope : scope) ?? undefined,
    };
    await checkGrant(tx, accountId, userId, grant);
    row.role = grant.role ?? null;
    row.scope = scopeOf(grant.scope);
    row.invitedBy = userId;
    await changed(tx, change);
    return toInvite(row);
  });
  await auditChange(ctx, change);
  return invite;
}

/** The signed-in person accepts once. No existing membership or primary account is overwritten. */
export async function acceptInvite(ctx: Ctx, token: string): Promise<void> {
  const userId = person(ctx);
  if (!/^[a-f0-9]{64}$/.test(token)) throw invalid();
  const inviteTokenHash = hash(token);
  const found = await ctx.em.findOne(AccountInvite, { inviteTokenHash });
  if (!found) throw invalid();
  const accountId = found.accountId;
  await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockAccount(tx, accountId);
    // A resend may have replaced the hash while acceptance was waiting for the account lock.
    const row = await em.findOne(AccountInvite, { id: found.id, accountId }, { refresh: true });
    if (
      !row ||
      row.inviteTokenHash !== inviteTokenHash ||
      row.acceptedAt ||
      row.revokedAt ||
      row.expiresAt <= new Date()
    )
      throw invalid();
    const user = await em.findOne(User, { id: userId }, { refresh: true });
    if (!user || user.email.toLowerCase() !== row.inviteEmail.toLowerCase()) throw forbidden();
    if (await em.count(AccountMember, { accountId, userId })) throw conflict();
    const grant = { role: row.role ?? undefined, scope: row.scope ?? undefined };
    const rights = await validateGrant(tx, accountId, grant);
    // The inviter must still be here, holding all of it: leaving or losing a right ends the invite.
    if (!(await inviterHolds(tx, accountId, row.invitedBy, grant))) throw invalid();
    addAccountMember(em, { accountId, userId, role: row.role ?? '', rights, isPrimary: false });
    row.acceptedAt = new Date();
    await changed(tx, { step: 'accept_invite', accountId, inviteId: row.id, userId });
  });
  await auditChange(ctx, { step: 'accept_invite', accountId, inviteId: found.id, userId });
}
