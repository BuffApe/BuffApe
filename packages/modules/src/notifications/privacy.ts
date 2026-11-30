import type { Contribution } from '@buffcore/server';
import { IDENTITY_SQL } from '../identity/index.ts';
import {
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
} from '../privacy/index.ts';
import { claimsOf, dropAccountClaims } from './domain-claims.ts';
import { Notification, NotificationSettings } from './entities.ts';

/**
 * Notifications' part of privacy. An account's export holds its messages (in-app copy included;
 * what a kind renders from only waits for the send job, so it never leaves) and its members'
 * settings, and when it claimed each sending domain that is still unverified. Deleting a subject (a profile) deletes the messages about it; deleting an account, its
 * messages and those of the people who go with it (`userIds`), with their settings, and its domain
 * claims (and, best effort, those identities at SES). Retention
 * deletes rows older than its days.
 */

const DAY_MS = 86_400_000;

export const privacyHooks: Contribution[] = [
  onExportAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.find(Notification, { accountId }, { orderBy: { id: 'asc' } });
    const messages = rows.map(
      ({ renderData: _d, updatedAt: _u, inAppTitle, inAppBody, ...row }) => ({
        ...row,
        title: inAppTitle,
        body: inAppBody,
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      }),
    );
    const settings = await ctx.em.execute<
      { user_id: string; off: unknown; quiet_hours: unknown }[]
    >(
      `select user_id, off, quiet_hours from notification_settings
       where user_id in (select user_id from ${IDENTITY_SQL.members} m where account_id = ?)
       order by user_id`,
      [accountId],
    );
    const claims = await claimsOf(ctx, accountId);
    const json: Record<string, unknown> = {};
    if (messages.length) json['notifications/messages.json'] = messages;
    if (settings.length) {
      json['notifications/settings.json'] = settings.map((s) => ({
        userId: s.user_id,
        off: s.off,
        quietHours: s.quiet_hours,
      }));
    }
    if (claims.length) {
      json['notifications/domain-claims.json'] = claims.map((c) => ({
        domain: c.domain,
        claimedAt: new Date(c.created_at).toISOString(),
      }));
    }
    return Object.keys(json).length ? { json } : {};
  }),
  // The messages about it: a row's `profileId` is the subject it is about.
  onDeleteSubject.add(async (ctx, { id }) => {
    await ctx.em.nativeDelete(Notification, { profileId: id });
    return {};
  }),
  onDeleteAccount.add(async (ctx, { accountId, userIds }) => {
    const users = [...userIds];
    await ctx.em.nativeDelete(Notification, {
      $or: [{ accountId }, { recipientKind: 'member', recipientId: { $in: users } }],
    });
    await ctx.em.nativeDelete(NotificationSettings, { userId: { $in: users } });
    await dropAccountClaims(ctx, accountId);
    return {};
  }),
  onRetention.add(async (ctx, days) => {
    const before = new Date(Date.now() - days.notifications * DAY_MS);
    await ctx.em.nativeDelete(Notification, { createdAt: { $lt: before } });
  }),
];
