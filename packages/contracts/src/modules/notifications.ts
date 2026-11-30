import { z } from 'zod';
import { cursorQuery, ok, page, zId } from '../common.ts';
import { route } from '../route.ts';
import { getStatus } from './ops-status.ts';

// Notifications (core): `notify` sends the kinds modules declare; a person's settings say which
// channels they turned off and when their quiet hours are. With `in-app-notifications`, the list.

export const NOTIFICATION_CHANNELS = ['email', 'push', 'in-app'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** Who a message may reach: a member, an operator, or a device in profile mode. */
export const NOTIFICATION_RECIPIENTS = ['member', 'operator', 'device'] as const;

/**
 * A delivery-log row's state. Email and push rows wait for the send job (`queued`; a push in
 * quiet hours is `held` until they end), then are `sent` or `failed` with a reason; an email
 * provider's events later mark one `delivered` or `bounced`. In-app rows are `sent` when written.
 */
export const NOTIFICATION_STATUSES = [
  'queued',
  'held',
  'sent',
  'delivered',
  'bounced',
  'failed',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** A time of day, `HH:MM` on a 24-hour clock. */
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time like 21:30');

/** True for an IANA time zone this runtime knows, e.g. `America/New_York`. */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Quiet hours in the person's time zone: push waits until they end, unless the kind is urgent.
 * `from` after `to` runs overnight (21:00 to 07:00); `from` equal to `to` is never quiet.
 */
export const QuietHours = z.object({ from: timeOfDay, to: timeOfDay, timeZone: z.string() });
export type QuietHours = z.infer<typeof QuietHours>;

/** A kind of message the person may turn off, by channel. */
export const NotificationKindSetting = z.object({
  key: z.string(),
  /** Its name in the reader's language. */
  label: z.string(),
  channels: z.array(z.enum(NOTIFICATION_CHANNELS)),
  /** The channels the person turned off. */
  off: z.array(z.enum(NOTIFICATION_CHANNELS)),
});

export const NotificationSettings = z.object({
  kinds: z.array(NotificationKindSetting),
  quietHours: QuietHours.nullable(),
});
export type NotificationSettings = z.infer<typeof NotificationSettings>;

export const getNotificationSettings = route({
  method: 'GET',
  path: '/v1/notifications/settings',
  person: true,
  response: NotificationSettings,
  name: 'get_settings',
  description:
    "The signed-in person's notification settings: the kinds of message they may turn off, with each one's channels and those turned off, and their quiet hours.",
  closedBecause: "A person's app session",
});

export const updateNotificationSettings = route({
  method: 'PUT',
  path: '/v1/notifications/settings',
  person: true,
  body: z.object({
    /** Channels turned off, by kind; a kind left out has every channel on. */
    off: z.record(z.string(), z.array(z.enum(NOTIFICATION_CHANNELS))),
    quietHours: QuietHours.extend({
      timeZone: z.string().refine(isTimeZone, 'a time zone like America/New_York'),
    }).nullable(),
  }),
  response: NotificationSettings,
  name: 'update_settings',
  description:
    "Replace the signed-in person's notification settings. Only kinds that may be turned off are accepted; urgent kinds and email or in-app messages are never held by quiet hours.",
  closedBecause: "A person's app session",
});

// The in-app list (the `in-app-notifications` feature): the caller's own in-app messages.

/** One in-app message as the person reads it: written in their language when it was sent. */
export const InAppNotification = z.object({
  id: zId,
  /** The kind's key, as a module declares it: the product may pick an icon by it. */
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  /** Where tapping it goes, in the app. */
  link: z.string().nullable(),
  at: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});
export type InAppNotification = z.infer<typeof InAppNotification>;

export const listInAppNotifications = route({
  method: 'GET',
  path: '/v1/notifications',
  person: true,
  query: cursorQuery,
  response: page(InAppNotification),
  actors: ['device', 'profile'],
  name: 'list_in_app',
  description:
    "The caller's in-app messages, newest first: a member's or an operator's own, or a device's (a profile sees the device's and its own).",
  closedBecause: "A person's app session",
});

export const getUnreadCount = route({
  method: 'GET',
  path: '/v1/notifications/unread-count',
  person: true,
  response: z.object({ count: z.number().int().min(0) }),
  actors: ['device', 'profile'],
  name: 'count_unread',
  description: "How many of the caller's in-app messages are unread, for the product's bell.",
  closedBecause: "A person's app session",
});

export const markNotificationRead = route({
  method: 'POST',
  path: '/v1/notifications/:notificationId/read',
  person: true,
  params: z.object({ notificationId: zId }),
  response: ok,
  actors: ['device', 'profile'],
  name: 'mark_read',
  description: "Mark one of the caller's in-app messages read. Marking it again changes nothing.",
  closedBecause: "A person's app session",
});

export const markAllNotificationsRead = route({
  method: 'POST',
  path: '/v1/notifications/read-all',
  person: true,
  response: ok,
  actors: ['device', 'profile'],
  name: 'mark_all_read',
  description: "Mark every one of the caller's in-app messages read.",
  closedBecause: "A person's app session",
});

// The delivery log (Owner): an account's messages on every channel, for People › Messages.

/**
 * A row's state in the log: the stored status, but a message that failed because no service of
 * its channel is on (Admin › Services) is `no-service`.
 */
export const DELIVERY_STATUSES = [...NOTIFICATION_STATUSES, 'no-service'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const DeliveryRow = z.object({
  id: zId,
  /** The kind's key. */
  kind: z.string(),
  /** The kind's name in the reader's language (the key when the kind has no label). */
  label: z.string(),
  channel: z.enum(NOTIFICATION_CHANNELS),
  recipientKind: z.enum(NOTIFICATION_RECIPIENTS),
  /** The recipient by name: a member's or operator's name, or a device's; null once gone. */
  to: z.string().nullable(),
  /** The language it was written in. */
  locale: z.string(),
  at: z.iso.datetime(),
  status: z.enum(DELIVERY_STATUSES),
  /** Why it failed or bounced: a short code or the provider's answer (no addresses). */
  reason: z.string().nullable(),
  /** A held push: when the recipient's quiet hours end and it goes. */
  heldUntil: z.iso.datetime().nullable(),
  /** An in-app message's title as sent; email and push rows keep no copy. */
  title: z.string().nullable(),
});
export type DeliveryRow = z.infer<typeof DeliveryRow>;

export const adminListDeliveries = route({
  method: 'GET',
  path: '/v1/admin/accounts/:accountId/notifications',
  params: z.object({ accountId: zId }),
  query: cursorQuery,
  response: page(DeliveryRow),
  roles: ['owner'],
  name: 'list_deliveries',
  description:
    "An account's delivery log, newest first: each message on each channel, to whom, in which language, and what became of it.",
  closedBecause: "An operator's console action",
});

// Operator alerts (BR4): each operator who can see Status chooses what reaches them about an
// incident (a Status line going down, or one a module raises). Who can see Status is its roles.

/**
 * Urgent: email and push at once, one per incident and one on recovery; on until turned off.
 * The digest: one email a day; off until turned on.
 */
export const OperatorAlerts = z.object({ urgent: z.boolean(), digest: z.boolean() });
export type OperatorAlerts = z.infer<typeof OperatorAlerts>;

export const getOperatorAlerts = route({
  method: 'GET',
  path: '/v1/admin/notifications/alerts',
  response: OperatorAlerts,
  roles: getStatus.roles,
  name: 'get_alerts',
  description:
    "The signed-in operator's alerts: urgent (email and push when something goes down, and once more when it recovers) and the daily digest (one email a day with what went wrong).",
  closedBecause: "An operator's console action",
});

export const setOperatorAlerts = route({
  method: 'PATCH',
  path: '/v1/admin/notifications/alerts',
  body: OperatorAlerts.partial(),
  response: OperatorAlerts,
  roles: getStatus.roles,
  name: 'set_alerts',
  description:
    "Turn the signed-in operator's urgent alerts or daily digest on or off; a field left out stays as it is.",
  closedBecause: "An operator's console action",
});
