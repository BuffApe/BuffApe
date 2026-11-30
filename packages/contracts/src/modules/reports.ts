import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * "Report a problem" (`inbox`), re-exported from `@buffcore/contracts/inbox`: a member, or a profile
 * on a device, reports a problem from the app. Each lands in Support or, by the product's category,
 * in Safety as a flag. The text is the person's words: it lives only on the report, marked
 * sensitive, and never reaches a log, an event or the inbox item's detail.
 */

/** The longest report, in characters. */
export const REPORT_TEXT_MAX = 2000;

/** Reports a person may send in an hour; the next is refused (`too_many_reports`). */
export const REPORTS_PER_HOUR = 5;

/** A category's key, as the product names it in `inbox: { reports }` (e.g. `problem`). */
export const ReportCategoryKey = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

/** What a report is about, as `<type>:<id>` (e.g. `session:<id>`): never free text. */
export const ReportRef = z.string().regex(/^[a-z][a-z0-9_]{0,39}:[A-Za-z0-9_-]{1,100}$/);

/** A report as it was sent: on its opened inbox item (an audited read) and in its account's export. */
export const Report = z.object({
  id: zId,
  category: z.string(),
  /** What the person wrote (marked sensitive: `content`). */
  text: z.string(),
  ref: z.string().nullable(),
  /** The reporter's language: a reply is written in it. */
  locale: z.string(),
  /** Who sent it: a member, or a profile on a device (one of the two). */
  userId: zId.nullable(),
  /** Kept until the inbox screens' prototype, which shows who sent it. */
  profileId: zId.nullable(),
  accountId: zId.nullable(),
  createdAt: z.iso.datetime(),
});
export type Report = z.infer<typeof Report>;

export const sendReport = route({
  method: 'POST',
  path: '/v1/reports',
  body: z.object({
    category: ReportCategoryKey,
    text: z
      .string()
      .trim()
      .min(1)
      .max(REPORT_TEXT_MAX)
      // Postgres can't keep a NUL character: refused here, never in a database error.
      .refine((text) => !text.includes('\u0000')),
    ref: ReportRef.optional(),
  }),
  response: z.object({ id: zId, displayId: z.string() }),
  actors: ['device', 'profile'],
  name: 'send_report',
  description: `Report a problem, as a member or a profile on a device: one of the product's categories, what happened (up to ${REPORT_TEXT_MAX} characters) and, optionally, what it is about (\`session:<id>\`). It lands in Support, or in Safety as a flag, by category; ${REPORTS_PER_HOUR} an hour per person.`,
  closedBecause: "A person's app session",
});

export const listReportCategories = route({
  method: 'GET',
  path: '/v1/reports/categories',
  person: true,
  response: z.object({ categories: z.array(z.string()) }),
  actors: ['device', 'profile'],
  name: 'list_report_categories',
  description:
    'The categories a report may have, as the product names them; the app shows each in its own words.',
  closedBecause: "A person's app session",
});
