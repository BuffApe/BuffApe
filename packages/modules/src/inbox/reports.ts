import {
  closeReport as closeReportRoute,
  type INBOX_STATUSES,
  listReportCategories,
  listReports as listReportsRoute,
  type NoDraftReason,
  REPORTS_PER_HOUR,
  type Report,
  type ReportRow,
  sendReport as sendReportRoute,
} from '@buffcore/contracts/inbox';
import { type InferEntity, uuidv7 } from '@buffcore/db';
import {
  type Actor,
  AppError,
  type Ctx,
  callerAccountId,
  forbidden,
  handle,
  isAppError,
  notFound,
  pageOf,
} from '@buffcore/server';
import { inboxSettings, type ReportCategory } from './config.ts';
import { InboxItem, ProblemReport } from './entities.ts';
import { inboxKinds, onReport } from './kinds.ts';
import { closeDraftsAbout, openItem } from './service.ts';

/**
 * "Report a problem" (PRIVACY_SECURITY.md): a member, or a profile on a device, reports from the
 * app. The product's category decides where it lands: Support (an item of kind `report`), or Safety
 * as a flag of a severity. The person's words stay on the report row; the item holds the category.
 */

/** Support's item kind. A report's item, in Support or Safety, is about `report:<id>`. */
export const REPORT = 'report';
const REF_PREFIX = 'report:';

/** The kind a category that lands in Safety opens: `safety`'s flag. */
const FLAG = 'flag';

/** How a person closes a report without replying. */
export const CLOSED = 'closed';

const tooManyReports = () =>
  new AppError(
    { code: 'too_many_reports', status: 429, messageKey: 'inbox.errors.tooManyReports' },
    { max: REPORTS_PER_HOUR },
  );

export const reportClosed = new AppError({
  code: 'report_closed',
  status: 409,
  messageKey: 'inbox.errors.reportClosed',
});

/** Who sends a report: a member, or a profile on a device. Nobody else has problems to report. */
function reporterOf(ctx: Ctx) {
  const actor = ctx.actor;
  const accountId = callerAccountId(ctx) ?? null;
  if (actor?.kind === 'member') return { userId: actor.id, profileId: null, accountId };
  if (actor?.kind === 'profile') return { userId: null, profileId: actor.id, accountId };
  throw forbidden();
}

/** Count a report against its sender's hour: the one after `REPORTS_PER_HOUR` is refused. */
async function countReport(ctx: Ctx, actor: Actor): Promise<void> {
  const key = `${ctx.app.keyPrefix}inbox:reports:${actor.kind}:${actor.id}`;
  const replies = await ctx.app.redis.multi().incr(key).expire(key, 3_600, 'NX').exec();
  if (Number(replies?.[0]?.[1] ?? 0) > REPORTS_PER_HOUR) throw tooManyReports();
}

export interface ReportInput {
  category: string;
  text: string;
  ref?: string | undefined;
}

/** Where a category lands, or `validation_failed` naming the product's categories. */
function landingOf(ctx: Ctx, category: string): ReportCategory {
  const categories = inboxSettings(ctx.app).reports;
  const landing = categories[category];
  if (!landing) {
    throw new AppError('validation_failed', {
      unknownCategory: category,
      categories: Object.keys(categories),
    });
  }
  // `buffcoreModules` refuses to start without it; a hand-made composition is told here.
  if (landing.as === FLAG && !inboxKinds.entries(ctx.app).has(FLAG)) {
    throw new Error(`Report category "${category}" lands as a flag: compose the safety package`);
  }
  return landing;
}

/**
 * A database error carries the failing row in its message (Postgres's "Failing row contains (…)",
 * which MikroORM appends as `detail`). Only its first line goes on, with the stack it had less
 * everything after that line, so the words never reach a log or an error report.
 */
function withoutRow(error: unknown): unknown {
  if (!(error instanceof Error) || isAppError(error)) return error;
  const [first = ''] = error.message.split('\n');
  const rest = error.message.slice(first.length);
  const safe = new Error(first);
  safe.name = error.name;
  safe.stack = rest ? (error.stack ?? '').split(rest).join('') : (error.stack ?? '');
  return safe;
}

/**
 * Send a report as `ctx.actor`: its item lands in Support or, by category, as a flag, in the same
 * transaction as the report. A report in Support is told to `onReport` in that transaction
 * (`automation` drafts its reply). The answer is the report's ID and its item's display ID.
 */
export async function sendReport(
  ctx: Ctx,
  input: ReportInput,
): Promise<{ id: string; displayId: string }> {
  const reporter = reporterOf(ctx);
  const landing = landingOf(ctx, input.category);
  await countReport(ctx, ctx.actor as Actor);
  const id = uuidv7();
  const defaultT = ctx.app.i18n.forLocale(ctx.app.product.locales[0] ?? 'en');
  const item = {
    subject: defaultT('inbox.reports.subject', { category: input.category }),
    ref: `${REF_PREFIX}${id}`,
    detail: { category: input.category },
    ...(reporter.accountId ? { accountId: reporter.accountId } : {}),
    ...(reporter.profileId ? { profileId: reporter.profileId } : {}),
  };
  try {
    return await ctx.em.transactional(async (em) => {
      const tx = { ...ctx, em };
      const opened =
        landing.as === FLAG
          ? await openItem(tx, {
              kind: FLAG,
              severity: landing.severity,
              ...item,
              detail: { ...item.detail, type: REPORT },
            })
          : await openItem(tx, { kind: REPORT, ...item });
      em.create(ProblemReport, {
        id,
        itemId: opened.id,
        category: input.category,
        reportText: input.text,
        ref: input.ref ?? null,
        locale: ctx.locale,
        ...reporter,
      });
      await em.flush();
      if (landing.as === 'report') {
        await onReport.call(ctx.app, tx, { reportId: id, itemId: opened.id });
      }
      return { id, displayId: opened.displayId };
    });
  } catch (error) {
    throw withoutRow(error);
  }
}

/** A report as its opened item shows it, and as its account's export lists it. */
export const toReport = (r: InferEntity<typeof ProblemReport>): Report => ({
  id: r.id,
  category: r.category,
  text: r.reportText,
  ref: r.ref ?? null,
  locale: r.locale,
  userId: r.userId ?? null,
  profileId: r.profileId ?? null,
  accountId: r.accountId ?? null,
  createdAt: r.createdAt.toISOString(),
});

/** The report an item is (`report:<id>`), in Support or Safety; undefined for other items. */
export async function reportOfItem(
  ctx: Ctx,
  item: { id: string; ref: string },
): Promise<Report | undefined> {
  if (!item.ref.startsWith(REF_PREFIX)) return undefined;
  const report = await ctx.em.findOne(ProblemReport, { itemId: item.id });
  return report ? toReport(report) : undefined;
}

/**
 * Close an open report in Support without a reply, with a person's note; AI drafts still waiting
 * about it close as rejected. When two people close it at once, one closes it and the other hears
 * it was closed.
 */
export async function closeReport(ctx: Ctx, itemId: string, note: string): Promise<void> {
  const closed = await ctx.em.nativeUpdate(
    InboxItem,
    { id: itemId, kind: REPORT, status: 'open' },
    {
      status: 'resolved',
      resolvedAt: new Date(),
      resolvedBy: ctx.actor?.id ?? 'system',
      resolution: CLOSED,
      decisionNote: note,
    },
  );
  if (closed) {
    await closeDraftsAbout(ctx, itemId);
    return;
  }
  if (!(await ctx.em.count(InboxItem, { id: itemId, kind: REPORT }))) throw notFound();
  throw reportClosed;
}

interface SupportRow {
  id: string;
  item_id: string;
  display_id: string;
  category: string;
  locale: string;
  user_id: string | null;
  profile_id: string | null;
  account_id: string | null;
  created_at: Date;
  status: (typeof INBOX_STATUSES)[number];
  resolution: string | null;
  resolved_at: Date | null;
  resolved_by: string | null;
  drafting: boolean;
  no_draft: NoDraftReason | null;
}

/** Support's list: reports whose item is in Support, oldest (or newest) first, without their text. */
export async function listReports(
  ctx: Ctx,
  query: { status?: (typeof INBOX_STATUSES)[number] | undefined; order: 'oldest' | 'newest' },
  cursor: string | undefined,
  limit: number,
): Promise<ReportRow[]> {
  const newest = query.order === 'newest';
  const where = ['i.kind = ?'];
  const params: unknown[] = [REPORT];
  if (query.status) {
    where.push('i.status = ?');
    params.push(query.status);
  }
  if (cursor) {
    where.push(newest ? 'r.id < ?' : 'r.id > ?');
    params.push(cursor);
  }
  const rows = await ctx.em.execute<SupportRow[]>(
    `select r.id, r.item_id, r.category, r.locale, r.user_id, r.profile_id, r.account_id,
       r.created_at, i.display_id, i.status, i.resolution, i.resolved_at, i.resolved_by,
       coalesce((i.detail->>'drafting')::boolean, false) as drafting,
       i.detail->>'noDraft' as no_draft
     from problem_reports r join inbox_items i on i.id = r.item_id
     where ${where.join(' and ')} order by r.id ${newest ? 'desc' : 'asc'} limit ?`,
    [...params, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    itemId: r.item_id,
    displayId: r.display_id,
    category: r.category,
    locale: r.locale,
    userId: r.user_id,
    profileId: r.profile_id,
    accountId: r.account_id,
    createdAt: new Date(r.created_at).toISOString(),
    status: r.status,
    resolution: r.resolution,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    resolvedBy: r.resolved_by,
    drafting: r.drafting,
    noDraft: r.no_draft,
  }));
}

export const reportRoutes = [
  handle(sendReportRoute, ({ body }, ctx) => sendReport(ctx, body)),

  handle(listReportCategories, async (_req, ctx) => ({
    categories: Object.keys(inboxSettings(ctx.app).reports),
  })),

  handle(listReportsRoute, async ({ query }, ctx) => {
    const { cursor, limit, ...filters } = query;
    const rows = await listReports(ctx, filters, cursor, limit + 1);
    return pageOf(rows, limit);
  }),

  handle(closeReportRoute, async ({ params, body }, ctx) => {
    await closeReport(ctx, params.itemId, body.note);
    return { ok: true };
  }),
];
