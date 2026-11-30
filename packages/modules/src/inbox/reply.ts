import { replyToReport as replyRoute } from '@buffcore/contracts/inbox';
import type { InferEntity } from '@buffcore/db';
import { reportReply } from '@buffcore/emails';
import {
  AppError,
  type Ctx,
  type Describe,
  handle,
  type NotificationKindDef,
  type NotificationRecipient,
  notFound,
} from '@buffcore/server';
import { accountMembers } from '../identity/index.ts';
import { notify } from '../notifications/index.ts';
import { subjectName } from '../privacy/index.ts';
import { InboxItem, ProblemReport } from './entities.ts';
import { REPORT, reportClosed } from './reports.ts';
import { closeDraftsAbout } from './service.ts';

/**
 * Replying to a report (PRIVACY_SECURITY.md#report-a-problem): a person sends a reply, their own
 * or an AI draft they edited; it is emailed to whoever reported, and the report closes as replied.
 * A member's report goes to that member, in their language. A profile's report (a device acting as
 * a child, who has no email) goes to the account's members, each in their language, naming the
 * profile. A profile is never emailed: the kind reaches members only.
 */

/** The message kind, and how a report closes when a reply was sent. */
export const REPLY = 'inbox.reply';
export const REPLIED = 'replied';

export const replyKinds: Record<string, NotificationKindDef> = {
  [REPLY]: {
    description:
      "The reply to a report: to the member who sent it, or to the account's members for a profile's.",
    label: 'inbox.notifications.reply',
    to: ['member'],
    channels: ['email'],
    // The answer to what they asked: never turned off.
    optional: false,
    email: reportReply,
  },
};

const unreachable = () =>
  new AppError({
    code: 'reporter_unreachable',
    status: 409,
    messageKey: 'inbox.errors.reporterUnreachable',
  });

type Report = InferEntity<typeof ProblemReport>;

/** An open report in Support, by its item; `not_found` or `report_closed` otherwise. */
async function openReport(ctx: Ctx, itemId: string): Promise<Report> {
  const item = await ctx.em.findOne(InboxItem, { id: itemId, kind: REPORT });
  const report = item && (await ctx.em.findOne(ProblemReport, { itemId }));
  if (!item || !report) throw notFound();
  if (item.status !== 'open') throw reportClosed;
  return report;
}

/** Who hears the reply: the member who reported, or every member of the profile's account. */
async function recipientsOf(ctx: Ctx, report: Report): Promise<NotificationRecipient[]> {
  if (report.userId) return [{ kind: 'member', id: report.userId }];
  if (!report.accountId) return [];
  const members = await accountMembers(ctx.em, report.accountId);
  return members.map((m) => ({ kind: 'member', id: m.userId }));
}

/** Set the report's item's state, if it is still `from` (so two people never both reply). */
const setState = (ctx: Ctx, itemId: string, from: 'open' | 'resolved', to: 'open' | 'resolved') =>
  ctx.em.nativeUpdate(
    InboxItem,
    { id: itemId, kind: REPORT, status: from },
    to === 'resolved'
      ? {
          status: to,
          resolvedAt: new Date(),
          // An approved reply (an agent's draft) was closed by the person who approved it (BC-D23).
          resolvedBy: ctx.approval?.approvedBy ?? ctx.actor?.id ?? 'system',
          resolution: REPLIED,
        }
      : { status: to, resolvedAt: null, resolvedBy: null, resolution: null },
  );

/**
 * Send a reply to an open report as `ctx.actor`, and close it as replied. The report closes first,
 * so it is answered once; if nobody can be emailed any more, it opens again and the reply fails.
 */
export async function replyToReport(ctx: Ctx, itemId: string, text: string): Promise<void> {
  const report = await openReport(ctx, itemId);
  const to = await recipientsOf(ctx, report);
  // A profile's report names it: its name from the package that owns profiles (privacy's subjects).
  const about = report.profileId ? { type: 'profile', id: report.profileId } : null;
  const profileName = await subjectName(ctx, about);
  if (!(await setState(ctx, itemId, 'open', 'resolved'))) throw reportClosed;
  try {
    const of = report.profileId ? { profileId: report.profileId } : {};
    const sent = to.length > 0 ? await notify(ctx, REPLY, to, { text, profileName }, of) : [];
    if (sent.length === 0) throw unreachable();
  } catch (error) {
    await setState(ctx, itemId, 'resolved', 'open');
    throw error;
  }
  await closeDraftsAbout(ctx, itemId);
}

/** A language's name in the reader's language, e.g. `es` → "Spanish". */
function languageName(reader: string, tag: string): string {
  try {
    return new Intl.DisplayNames([reader], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/**
 * What sending changes, for its AI draft: who is emailed and that the report closes. The draft
 * isn't an audited read, so it names nobody.
 */
const describeReply: Describe<typeof replyRoute> = async ({ params }, ctx) => {
  const item = await ctx.em.findOne(InboxItem, { id: params.itemId, kind: REPORT });
  const report = item && (await ctx.em.findOne(ProblemReport, { itemId: item.id }));
  if (!item || !report) return { effects: [], undo: null };
  const language = languageName(ctx.locale, report.locale);
  return {
    effects: [
      ctx.t(report.profileId ? 'inbox.reply.toMembers' : 'inbox.reply.toMember', { language }),
      ctx.t('inbox.reply.closes', { displayId: item.displayId }),
    ],
    // A sent email can't be taken back.
    undo: null,
  };
};

export const replyRoutes = [
  handle(
    replyRoute,
    async ({ params, body }, ctx) => {
      await replyToReport(ctx, params.itemId, body.text);
      return { ok: true };
    },
    { describe: describeReply },
  ),
];
