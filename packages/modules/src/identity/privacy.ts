import type { Contribution, Ctx, PrivacyDeletion } from '@buffcore/server';
import type { AccountDeletion, AccountPeople } from '../privacy/index.ts';
import { AccountInvite } from './account-invite-entity.ts';
import {
  Account,
  AccountMember,
  AuthAccount,
  AuthPasskey,
  AuthSession,
  AuthTwoFactor,
  User,
} from './entities.ts';
import { DEVICE_DAYS } from './new-device.ts';
import { listIdentities } from './outside/tokens.ts';
import {
  deletePartOffers,
  deletePeopleOffers,
  exportPartOffers,
  retainPartOffers,
} from './part-offer-privacy.ts';
import { SignInDevice } from './sign-in-device-entity.ts';

/**
 * Identity's part of privacy requests (PRIVACY_SECURITY.md). An export lists the account, its
 * members, their sign-ins and their known devices. Deleting an account deletes it, its memberships, and the members who
 * go with it (the deletion's `userIds`, which the privacy module reads with `accountUserIds` before
 * any hook runs) with their sign-in rows (passkeys and known devices too) and the invitations to their email in every account, and
 * signs them out at once. Expired sign-ins (with their IP address and browser) go daily, devices
 * not seen for 400 days (their cookie is gone) too, and
 * invitations 30 days after they were accepted, revoked or expired. Codes the sign-in library emails live
 * only in Redis, for 10 minutes; `auth_verifications` stays empty.
 */

/** The account's members who go with it: in no other account, and not staff (an operator stays). */
export async function accountUserIds(ctx: Ctx, accountId: string): Promise<string[]> {
  const rows = await ctx.em.execute<{ user_id: string }[]>(
    `select m.user_id from account_members m
     where m.account_id = ?
       and not exists (select 1 from account_members o where o.user_id = m.user_id and o.account_id <> m.account_id)
       and not exists (select 1 from operators op where op.user_id = m.user_id)`,
    [accountId],
  );
  return rows.map((r) => r.user_id);
}

async function listMembersIdentities(ctx: Ctx, userIds: string[]) {
  const lists = await Promise.all(
    userIds.map(async (userId) =>
      (await listIdentities(ctx, userId)).map((identity) => ({ userId, ...identity })),
    ),
  );
  return lists.flat();
}

async function exportIdentity(ctx: Ctx, { accountId }: AccountPeople) {
  const account = await ctx.em.findOne(Account, { id: accountId });
  if (!account) return {};
  const members = await ctx.em.execute(
    `select u.id, u.name, u.email, u.email_verified as "emailVerified", u.locale,
       u.created_at as "createdAt", m.role, m.rights, m.is_primary as "isPrimary"
     from account_members m join users u on u.id = m.user_id
     where m.account_id = ? order by m.created_at`,
    [accountId],
  );
  const signIns = await ctx.em.execute(
    `select s.user_id as "userId", s.created_at as "createdAt", s.expires_at as "expiresAt",
       s.ip_address as "ipAddress", s.user_agent as "userAgent"
     from auth_sessions s join account_members m on m.user_id = s.user_id
     where m.account_id = ? and m.role <> '' order by s.created_at`,
    [accountId],
  );
  const devices = await ctx.em.execute(
    `select d.user_id as "userId", d.browser, d.system, d.first_seen_at as "firstSeenAt",
       d.last_seen_at as "lastSeenAt"
     from sign_in_devices d join account_members m on m.user_id = d.user_id
     where m.account_id = ? and m.role <> '' order by d.first_seen_at`,
    [accountId],
  );
  const outside = await listMembersIdentities(
    ctx,
    (members as { id: string }[]).map((m) => m.id),
  );
  const { id, displayId, kind, timeZone, defaultLocale, signupSource, signupRefCode, roles } =
    account;
  const about = {
    id,
    displayId,
    kind,
    timeZone,
    defaultLocale,
    signupSource,
    signupRefCode,
    roles,
  };
  const invitations = await ctx.em.find(AccountInvite, { accountId });
  return {
    json: {
      'identity/account.json': { ...about, createdAt: account.createdAt },
      'identity/members.json': members,
      'identity/sign-ins.json': signIns,
      'identity/devices.json': devices,
      // Linked outside identities (provider, subject id, scopes): never a token.
      'identity/outside-identities.json': outside,
      'identity/invites.json': invitations.map(({ inviteTokenHash: _hash, ...invite }) => invite),
      ...(await exportPartOffers(ctx, accountId)),
    },
  };
}

/** The sign-in library keeps sessions in Redis too: drop them, so the members' cookies stop now. */
async function signOut(ctx: Ctx, userIds: readonly string[]): Promise<void> {
  const sessions = await ctx.em.find(
    AuthSession,
    { userId: { $in: [...userIds] } },
    { fields: ['token'] },
  );
  const prefix = `${ctx.app.keyPrefix}auth:`;
  await ctx.app.redis.del(
    ...sessions.map((s) => prefix + s.token),
    ...userIds.map((id) => `${prefix}active-sessions-${id}`),
  );
}

async function deleteAccount(
  ctx: Ctx,
  { accountId, userIds }: AccountDeletion,
): Promise<PrivacyDeletion> {
  if (userIds.length > 0) {
    await signOut(ctx, userIds);
    const users = await ctx.em.find(User, { id: { $in: [...userIds] } }, { fields: ['email'] });
    await deletePeopleOffers(
      ctx,
      userIds,
      users.map((u) => u.email),
    );
    await ctx.em.nativeDelete(AccountInvite, { inviteEmail: { $in: users.map((u) => u.email) } });
    const theirs = { userId: { $in: [...userIds] } };
    await ctx.em.nativeDelete(AuthSession, theirs);
    await ctx.em.nativeDelete(AuthAccount, theirs);
    await ctx.em.nativeDelete(AuthTwoFactor, theirs);
    await ctx.em.nativeDelete(AuthPasskey, theirs);
    await ctx.em.nativeDelete(SignInDevice, theirs);
    await ctx.em.nativeDelete(User, { id: { $in: [...userIds] } });
  }
  await ctx.em.nativeDelete(AccountMember, { accountId });
  await ctx.em.nativeDelete(AccountInvite, { accountId });
  await deletePartOffers(ctx, accountId);
  await ctx.em.nativeDelete(Account, { id: accountId });
  return {};
}

/** Invitations no longer pending (accepted, revoked or expired) are kept this many days. */
export const INVITE_KEEP_DAYS = 30;

async function retain(ctx: Ctx): Promise<void> {
  await ctx.em.nativeDelete(AuthSession, { expiresAt: { $lt: new Date() } });
  await ctx.em.nativeDelete(SignInDevice, {
    lastSeenAt: { $lt: new Date(Date.now() - DEVICE_DAYS * 86_400_000) },
  });
  const before = new Date(Date.now() - INVITE_KEEP_DAYS * 86_400_000);
  await retainPartOffers(ctx, before);
  await ctx.em.nativeDelete(AccountInvite, {
    $or: [
      { acceptedAt: { $lt: before } },
      { revokedAt: { $lt: before } },
      { expiresAt: { $lt: before } },
    ],
  });
}

/**
 * Identity answers privacy's hook points by their names: privacy builds on identity's services,
 * so importing its handles here would load the two packages in a loop.
 */
export const identityPrivacy: Contribution[] = [
  { to: 'privacy.onExportAccount', answer: exportIdentity },
  { to: 'privacy.onDeleteAccount', answer: deleteAccount },
  { to: 'privacy.onRetention', answer: retain },
];
