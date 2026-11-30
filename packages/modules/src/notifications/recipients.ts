import { NOTIFICATION_RECIPIENTS } from '@buffcore/contracts/notifications';
import type { EntityManager } from '@buffcore/db';
import { matchLocale } from '@buffcore/i18n';
import type { App, Ctx, NotificationRecipient } from '@buffcore/server';
import { activeOperators, findAccount, findPeople, homeAccountId } from '../identity/index.ts';
import { deviceRecipient } from './points.ts';
import { DEFAULT_SETTINGS, type Settings, settingsOf } from './settings.ts';

/** A kind of recipient the delivery log and push tokens hold: a member, an operator or a device. */
export type StoredRecipientKind = (typeof NOTIFICATION_RECIPIENTS)[number];

/** A recipient's kind as stored; any other kind has no rows, so it is a mistake to store one. */
export function storedKind(kind: string): StoredRecipientKind {
  const known = (NOTIFICATION_RECIPIENTS as readonly string[]).includes(kind);
  if (!known) throw new Error(`Notifications hold no recipient of kind "${kind}"`);
  return kind as StoredRecipientKind;
}

/** Who a message goes to, read when it is sent. */
export interface Recipient {
  to: NotificationRecipient;
  /** For the delivery log and privacy; none for an operator. */
  accountId: string | null;
  /** The language to write in, one the product has. */
  locale: string;
  settings: Settings;
}

/** The first of the person's languages the product has, else the product's first. */
const languageOf = (app: App, wanted: readonly (string | null | undefined)[]) =>
  matchLocale(
    wanted.filter((tag): tag is string => Boolean(tag)),
    app.product.locales,
  );

/** A member of a live account: their account is their primary one (else their first). */
async function member(em: EntityManager, app: App, to: NotificationRecipient) {
  const [user] = await findPeople(em, [to.id]);
  const accountId = await homeAccountId(em, to.id);
  const account = accountId ? await findAccount(em, accountId, { live: true }) : null;
  if (!user || !account) return null;
  const locale = languageOf(app, [user.locale, account.defaultLocale]);
  return { to, accountId: account.id, locale, settings: await settingsOf(em, user.id) };
}

/** An active operator. */
async function operator(em: EntityManager, app: App, to: NotificationRecipient) {
  const [staff] = await activeOperators(em, { userIds: [to.id] });
  const [user] = staff ? await findPeople(em, [to.id]) : [];
  if (!user) return null;
  const locale = languageOf(app, [user.locale]);
  return { to, accountId: null, locale, settings: await settingsOf(em, user.id) };
}

/** A device (`devices` answers who it is): the named profile's language, else its account's. */
async function device(
  ctx: Ctx,
  em: EntityManager,
  to: NotificationRecipient,
  profileId: string | null,
) {
  const found = await deviceRecipient.call(ctx.app, ctx, { deviceId: to.id, profileId });
  const account = found ? await findAccount(em, found.accountId, { live: true }) : null;
  if (!found || !account) return null;
  const locale = languageOf(ctx.app, [found.profileLocale, account.defaultLocale]);
  return { to, accountId: account.id, locale, settings: DEFAULT_SETTINGS };
}

/**
 * Who `to` is now, or null when there is no such recipient any more (a deleted account, a
 * disabled operator, a revoked device): `notify` sends them nothing.
 */
export async function recipientOf(
  ctx: Ctx,
  em: EntityManager,
  to: NotificationRecipient,
  profileId: string | null,
): Promise<Recipient | null> {
  if (to.kind === 'member') return member(em, ctx.app, to);
  if (to.kind === 'operator') return operator(em, ctx.app, to);
  return device(ctx, em, to, profileId);
}

/** The address an email goes to (a member's or an operator's), read when it is sent. */
export async function addressOf(em: EntityManager, userId: string): Promise<string | null> {
  const [person] = await findPeople(em, [userId]);
  return person?.email ?? null;
}
