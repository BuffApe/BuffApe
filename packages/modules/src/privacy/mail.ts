import { PRIVACY_SCREEN_PATH } from '@buffcore/contracts/privacy';
import type { EntityManager } from '@buffcore/db';
import { type EmailTemplate, privacyDeletionAsked, renderEmail } from '@buffcore/emails';
import { type App, type Ctx, sendMail } from '@buffcore/server';
import {
  accountMembers,
  findAccount,
  findPeople,
  memberContacts,
  OWNER,
} from '../identity/index.ts';
import { PrivacyRequest } from './entities.ts';
import { subjectName } from './people.ts';

/** Someone to tell: an address and the language to write in. */
export interface Recipient {
  email: string;
  locale: string;
}

/** Who privacy's emails go to: the account's members, and the account's time zone. */
export interface Audience {
  recipients: Recipient[];
  timeZone: string;
}

/** The app's privacy screen, where an account Owner downloads and a member cancels, signed in. */
export const privacyLink = (app: App) => `${app.env.APE_APP_URL}${PRIVACY_SCREEN_PATH}`;

/** Only the account's Owners hear that a copy of everyone's data is ready. */
export async function exportRecipients(
  em: EntityManager,
  app: App,
  accountId: string,
): Promise<Recipient[]> {
  const [account, members] = await Promise.all([
    findAccount(em, accountId),
    accountMembers(em, accountId),
  ]);
  const owners = await findPeople(
    em,
    members.filter((member) => member.role === OWNER).map((member) => member.userId),
  );
  const fallback = account?.defaultLocale ?? app.product.locales[0] ?? 'en';
  return owners.map(({ email, locale }) => ({ email, locale: locale ?? fallback }));
}

/**
 * Every member of the account, each in their own language (else the account's, else the
 * product's first). A deletion reads them before it deletes anything.
 */
export async function audienceOf(
  em: EntityManager,
  app: App,
  accountId: string,
): Promise<Audience> {
  const rows = await memberContacts(em, accountId);
  const fallback = app.product.locales[0] ?? 'en';
  return {
    recipients: rows.map((r) => ({
      email: r.email,
      locale: r.locale ?? r.defaultLocale ?? fallback,
    })),
    timeZone: rows[0]?.timeZone ?? 'UTC',
  };
}

/**
 * Send one email to each recipient, in their language. Every recipient is tried; the first
 * failure is thrown after, so it reaches Operations › Errors.
 */
export async function tell<P>(
  app: App,
  template: EmailTemplate<P>,
  props: P,
  recipients: readonly Recipient[],
): Promise<void> {
  const failures: unknown[] = [];
  for (const { email: to, locale } of recipients) {
    try {
      const t = app.i18n.forLocale(locale);
      const email = await renderEmail(template, props, {
        t,
        locale,
        productName: app.product.name,
      });
      await sendMail(app, { to, ...email, template: template.key });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw failures[0];
}

/** The job after a deletion is asked: tell the members when it will run, unless it was cancelled. */
export async function tellAsked(payload: unknown, ctx: Ctx): Promise<void> {
  const { requestId } = payload as { requestId: string };
  const row = await ctx.em.findOne(PrivacyRequest, { id: requestId, status: 'waiting' });
  if (!row?.holdUntil) return;
  const { recipients, timeZone } = await audienceOf(ctx.em, ctx.app, row.accountId);
  const subject = row.subjectType && row.subjectId && { type: row.subjectType, id: row.subjectId };
  const props = {
    // The emails name the subject a deletion is of (a profile's name), none for an account's.
    profileName: await subjectName(ctx, subject || null),
    holdUntil: row.holdUntil,
    timeZone,
    link: privacyLink(ctx.app),
  };
  await tell(ctx.app, privacyDeletionAsked, props, recipients);
}
