import type { T } from '@buffcore/i18n';

/** Notification kinds (v0.5): what a module adds with `notificationKinds.add`, read by `notify`. */

export type NotificationChannel = 'email' | 'push' | 'in-app';

/** Who a message may reach: a member, an operator, or a kind of recipient a package adds. */
export type NotificationRecipientKind = 'member' | 'operator' | (string & {});

export interface NotificationRecipient {
  kind: NotificationRecipientKind;
  id: string;
}

/** A message's push and in-app text, in the recipient's language. */
export interface NotificationText {
  title: string;
  body: string;
  /** Where a tap goes: a path in the app or the console. */
  link?: string;
}

type TextRenderer = (data: never, t: T) => NotificationText;

/**
 * A kind of message. `notify(ctx, kind, to, data)` refuses any recipient whose kind isn't in
 * `to` (the recipient policy), and renders each message in its recipient's language when sent.
 */
export interface NotificationKindDef {
  description?: string;
  /** A translation key: its name in a person's notification settings (the key when unset). */
  label?: string;
  to: readonly NotificationRecipientKind[];
  channels: readonly NotificationChannel[];
  /** A person may turn it off, per channel, in their settings. Default true. */
  optional?: boolean;
  /** Skips quiet hours (v0.6 paging). */
  urgent?: boolean;
  /** The email: a template made with `defineEmail` from `@buffcore/emails`, given the data. */
  email?: { key: string };
  /**
   * One shared text, or a renderer per text channel, in the recipient's language.
   * Push passes through FCM/APNs and shows on a lock screen; names and detail belong in inApp.
   */
  text?: TextRenderer | { push?: TextRenderer; inApp?: TextRenderer };
}

/** One push message for one recipient (notifications' `sendPush`, answered by `push`). */
export interface OutgoingPush {
  /** Its row in the delivery log. */
  notificationId: string;
  to: NotificationRecipient;
  title: string;
  body: string;
  link?: string;
  /**
   * The same on every try of the job that sends it (`ctx.job.key`): each provider gives it as its
   * collapse ID or tag, so a push sent again after a crash replaces the first instead of showing twice.
   */
  idempotencyKey?: string;
}

/** What became of a push: sent to at least one of the recipient's tokens, or why not. */
export interface PushOutcome {
  status: 'sent' | 'failed';
  reason?: string;
}
