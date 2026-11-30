import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_RECIPIENTS,
  NOTIFICATION_STATUSES,
  type NotificationChannel,
  type QuietHours,
} from '@buffcore/contracts/notifications';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * One row per message per channel: the delivery log and, for `in-app` rows, the in-app list.
 * In-app rows keep the title, body and link as sent. Email and push rows keep no body: what the
 * kind renders from waits on the row only until the send job renders it, then is cleared; an
 * email keeps the provider's message ID, which its delivery events find it by.
 *
 * Marks redact by property name everywhere (logs, stored AI inputs), so the marked properties
 * have names nothing else uses; their columns stay `data`, `title` and `body`.
 */
export const Notification = defineEntity({
  name: 'Notification',
  tableName: 'notifications',
  indexes: [{ properties: ['recipientId', 'channel', 'createdAt'] }],
  properties: {
    /** `notify` gives each row its ID. */
    id: primaryId(),
    /** The kind's key, as a module declares it in `notificationKinds`. */
    kind: p.text(),
    channel: p.enum(NOTIFICATION_CHANNELS),
    recipientKind: p.enum(NOTIFICATION_RECIPIENTS),
    /** A user (a member or an operator) or a device. */
    recipientId: p.uuid(),
    /** The account it belongs to, for the delivery log and privacy; none for an operator. */
    accountId: p.uuid().nullable().index(),
    /** The profile the message names, if any. */
    profileId: p.uuid().nullable(),
    /** The language it was written in: the recipient's, read when it was sent. */
    locale: p.text(),
    status: p.enum(NOTIFICATION_STATUSES),
    /** Why it wasn't sent: a short code, or the provider's answer. */
    reason: p.text().nullable(),
    /** The email provider's message ID. */
    messageId: p.text().nullable().index(),
    /** What the kind renders from, until the send job has sent it. */
    renderData: p.json<Record<string, unknown>>().fieldName('data').nullable(),
    inAppTitle: p.text().fieldName('title').nullable(),
    inAppBody: p.text().fieldName('body').nullable(),
    link: p.text().nullable(),
    /** In-app: when the person read it. */
    readAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    updatedAt: p
      .datetime()
      .onCreate(() => new Date())
      .onUpdate(() => new Date()),
  },
});
markSensitive('Notification', {
  renderData: 'contact',
  inAppTitle: 'contact',
  inAppBody: 'contact',
});

/**
 * A person's settings (members and operators, by user): channels turned off by kind, quiet hours,
 * and an operator's alerts (`alerts.ts`): urgent on and the digest off until they change them.
 */
export const NotificationSettings = defineEntity({
  name: 'NotificationSettings',
  tableName: 'notification_settings',
  properties: {
    userId: p.uuid().primary(),
    off: p.json<Record<string, NotificationChannel[]>>(),
    quietHours: p.json<QuietHours>().nullable(),
    urgentAlerts: p.boolean().default(true),
    alertDigest: p.boolean().default(false),
    updatedAt: p.datetime(),
  },
});

/** One open incident per key: a second raise while it is open changes nothing. */
const OPEN_ONE =
  'create unique index "notification_incidents_open_key" on "notification_incidents" ("key") where "recovered_at" is null';

/**
 * An incident (`incidents.ts`): a Status line that went down, degraded or stopped reporting, or
 * an alert a module raised, from when it started until it recovered. Only what the operators'
 * messages say: the key, a name (a catalog key or the module's words), the state, the times and
 * where to look. Rows recovered over a week ago are removed.
 */
export const NotificationIncident = defineEntity({
  name: 'NotificationIncident',
  tableName: 'notification_incidents',
  indexes: [{ name: 'notification_incidents_open_key', expression: OPEN_ONE }],
  properties: {
    id: primaryId(),
    key: p.text(),
    name: p.text(),
    state: p.enum(['down', 'degraded', 'unknown'] as const),
    startedAt: p.datetime(),
    recoveredAt: p.datetime().nullable(),
    /** The screen that explains it, a console path or a full URL; none: Operations › Status. */
    link: p.text().nullable(),
  },
});

/**
 * An inbound mail that was handled or is failing (`inbound-seen.ts`): a hash of its source and
 * Message-ID, never the message, an address or an ID. Rows older than a week are removed.
 */
export const NotificationInbound = defineEntity({
  name: 'NotificationInbound',
  tableName: 'notification_inbound',
  indexes: [{ properties: ['at'] }],
  properties: {
    key: p.text().primary(),
    state: p.enum(['done', 'failed'] as const),
    /** How many tries the hook has failed on it. */
    attempts: p.integer().default(0),
    at: p.datetime(),
  },
});

/**
 * When a member claimed a sending domain (`domain-claims.ts`): a claim not verified within 72
 * hours is removed. The domain and the account, nothing else; a row lasts only until the claim is
 * verified, removed or expired.
 */
export const NotificationDomainClaim = defineEntity({
  name: 'NotificationDomainClaim',
  tableName: 'notification_domain_claims',
  properties: {
    domain: p.text().primary(),
    accountId: p.uuid(),
    createdAt: p.datetime(),
  },
});

export const notificationEntities = [
  Notification,
  NotificationSettings,
  NotificationIncident,
  NotificationInbound,
  NotificationDomainClaim,
];
