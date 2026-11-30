import type { EmailTemplate } from '@buffcore/emails';
import type { T } from '@buffcore/i18n';
import {
  type App,
  type NotificationKindDef,
  type NotificationText,
  registry,
} from '@buffcore/server';

type TextRenderer = (data: never, t: T) => NotificationText;

/**
 * A kind as `notify` reads it: its key, and `label`, a translation key naming it in a person's
 * settings (the key itself when there is none).
 */
export type NotificationKind = NotificationKindDef & { key: string; label?: string };

/** What is wrong in a kind, or nothing: a mistake stops the start, naming the kind. */
function kindProblem(kind: NotificationKindDef): string | undefined {
  if (kind.to.length === 0) return 'names no recipients (to)';
  if (kind.channels.length === 0) return 'names no channels';
  const email = kind.email as Partial<EmailTemplate<unknown>> | undefined;
  if (kind.channels.includes('email') && typeof email?.subject !== 'function') {
    return 'sends email: give it a template made with defineEmail (email)';
  }
  for (const channel of ['push', 'in-app'] as const) {
    if (!kind.channels.includes(channel)) continue;
    const text = typeof kind.text === 'function' ? kind.text : kind.text?.[textKey(channel)];
    if (typeof text !== 'function') return `sends ${channel} messages: give it text`;
  }
  return undefined;
}

/**
 * The kinds of message `notify` sends, notifications' registry: a package adds its own in its
 * manifest's `contributes`, `notificationKinds.add({ 'bookings.reminder': reminder })`.
 */
export const notificationKinds = registry<NotificationKindDef>('notifications.kinds', {
  check: kindProblem,
});

/** Every kind in the composition, by key. */
export const kindsOf = (app: App): ReadonlyMap<string, NotificationKind> =>
  new Map([...notificationKinds.entries(app)].map(([key, kind]) => [key, { ...kind, key }]));

export function notificationKind(app: App, key: string): NotificationKind {
  const kind = notificationKinds.entries(app).get(key);
  if (!kind) throw new Error(`Notification kind "${key}" is not declared by any module`);
  return { ...kind, key };
}

const textKey = (channel: 'push' | 'in-app') => (channel === 'push' ? 'push' : 'inApp');

/** The channel's text in the recipient's language; checked at composition. */
export function textOf(
  kind: NotificationKind,
  data: unknown,
  t: T,
  channel: 'push' | 'in-app',
): NotificationText {
  const render = typeof kind.text === 'function' ? kind.text : kind.text?.[textKey(channel)];
  return (render as TextRenderer)(data as never, t);
}

/** A person may turn the kind off, channel by channel (`optional`, true unless it says false). */
export const mayTurnOff = (kind: NotificationKindDef) => kind.optional !== false;

/** The kind's channels this product sends: the in-app list only with `in-app-notifications`. */
export function channelsOf(app: App, kind: NotificationKindDef) {
  const inApp = app.product.features.includes('in-app-notifications');
  return kind.channels.filter((channel) => channel !== 'in-app' || inApp);
}
