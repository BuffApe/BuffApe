import {
  type DialRecords,
  getWeeklySummary,
  type WeeklySummary,
  type WeekNumbers,
} from '@buffcore/contracts/automation';
import { CONSOLE_HOME_AT_ROOT } from '@buffcore/contracts/content';
import type { InferEntity } from '@buffcore/db';
import { weeklySummary } from '@buffcore/emails';
import { baseLanguage, matchLocale } from '@buffcore/i18n';
import {
  type App,
  type Ctx,
  handle,
  type JobDef,
  type NotificationKindDef,
  type NotificationRecipient,
  type PurposeDef,
} from '@buffcore/server';
import { z } from 'zod';
import { run } from '../ai/index.ts';
import { activeOperators } from '../identity/index.ts';
import { notify, recipientOf } from '../notifications/index.ts';
import { AutomationSummary } from './entities.ts';
import en from './locales/en.ts';
import { lastWeek, recordsByTitle, type Week, weekNumbers, weekRecords } from './week.ts';

/** The console's Overview: its home, `/app` when a package answers the product's root (`root`). */
export const overviewLink = (app: Pick<App, 'env' | 'product'>) =>
  `${app.env.APE_ADMIN_URL.replace(/\/+$/, '')}${app.product.root ? CONSOLE_HOME_AT_ROOT : '/'}`;

/**
 * The weekly summary (AUTOMATION.md): a schedule (Monday 12:00 UTC unless the product sets
 * `summaryEvery`) gathers last week's numbers in code, and one call of `ops.weekly_summary` writes
 * a page from them in each Owner's language. Each active Owner gets it by email, and the Overview
 * reads the latest (`GET /v1/admin/automation/summary`). With the purpose off (or AI failing) no
 * page is written: the numbers alone. Counts and the business's own words only, never a person.
 */

export const SUMMARY = 'ops.weekly_summary';
export const SUMMARY_JOB = 'automation.weekly_summary';
export const SUMMARY_EVERY = '0 12 * * 1';

/** What the model writes: a short page, as paragraphs. */
const Page = z.object({ paragraphs: z.array(z.string().trim().min(1).max(1000)).min(1).max(6) });
type Page = z.infer<typeof Page>;

const INSTRUCTIONS = `You write a short weekly summary of a business for its owner, from last week's numbers.
Write two to four short paragraphs in plain words: what happened, what changed since the week before when it is given, and what needs the owner's attention (items waiting in the inbox, flags, failed backups, new errors, AI drafts people rejected).
Use only the numbers given. Never invent a number, a cause, a person or a name.
Don't repeat every number: the email lists them under your text. No headings, lists or Markdown.`;

export const summaryPurpose = (cls: string): PurposeDef => ({
  key: SUMMARY,
  class: cls,
  kind: 'call',
  description: en['automation.switches.ops.weekly_summary'],
  instructions: { v1: INSTRUCTIONS },
  output: Page,
  // AI off, capped or failing: no page, so the numbers go alone.
  fallback: () => null,
});

export const summaryKinds: Record<string, NotificationKindDef> = {
  [SUMMARY_JOB]: {
    description: 'The weekly summary, to every active Owner in their language.',
    label: 'automation.notifications.weeklySummary',
    to: ['operator'],
    channels: ['email'],
    email: weeklySummary,
  },
};

/** Every active Owner, each with the language they read. */
async function owners(ctx: Ctx) {
  const rows = await activeOperators(ctx.em, { role: 'owner' });
  const found = [];
  for (const row of rows) {
    const to: NotificationRecipient = { kind: 'operator', id: row.userId };
    const who = await recipientOf(ctx, ctx.em, to, null);
    if (who) found.push({ to, locale: who.locale });
  }
  return found;
}

/** One page in one language, or null when AI didn't write one (the purpose off, capped, failing). */
async function writePage(
  ctx: Ctx,
  locale: string,
  input: { numbers: WeekNumbers; before: WeekNumbers | null; records: unknown },
): Promise<string[] | null> {
  const { output } = await run<Page | null>(ctx, {
    purpose: SUMMARY,
    // The page's language, in the input too, so a recorded answer can be told apart by it.
    input: { product: ctx.app.product.name, language: locale, ...input },
    locale,
  });
  return output?.paragraphs ?? null;
}

/** The pages, one per language, from the week's numbers and the week before's. */
async function writePages(
  ctx: Ctx,
  week: Week,
  numbers: WeekNumbers,
  records: ReadonlyMap<string, DialRecords>,
  languages: readonly string[],
) {
  const before = await ctx.em.findOne(AutomationSummary, { weekFrom: lastWeek(week.start).from });
  const pages: Record<string, string[]> = {};
  for (const locale of languages) {
    const t = ctx.app.i18n.forLocale(locale);
    const input = {
      numbers,
      before: before?.numbers ?? null,
      records: recordsByTitle(records, t),
    };
    const page = await writePage(ctx, locale, input);
    if (page) pages[locale] = page;
  }
  return pages;
}

/** Keep the week's summary; false when it was already written. */
async function keep(ctx: Ctx, week: Week, numbers: WeekNumbers, pages: Record<string, string[]>) {
  const rows = await ctx.em
    .getKysely<{ automation_summaries: Record<string, unknown> }>()
    .insertInto('automation_summaries')
    .values({
      week_from: week.from,
      week_to: week.to,
      numbers: JSON.stringify(numbers),
      pages: JSON.stringify(pages),
      written_at: new Date(),
    })
    .onConflict((oc) => oc.column('week_from').doNothing())
    .returning('week_from')
    .execute();
  return rows.length > 0;
}

/**
 * Write last week's summary as of `now` and email it to every active Owner, once a week: a week
 * already written is left as it is. With no active Owner, the page is written in the product's
 * first language, for the Overview.
 */
export async function writeSummary(ctx: Ctx, now = new Date()): Promise<void> {
  const week = lastWeek(now);
  if (await ctx.em.count(AutomationSummary, { weekFrom: week.from })) return;
  const records = await weekRecords(ctx, week);
  const numbers = await weekNumbers(ctx, week, records);
  const to = await owners(ctx);
  const languages = [...new Set(to.map((o) => o.locale))];
  if (languages.length === 0) languages.push(ctx.app.product.locales[0] ?? 'en');
  const pages = await writePages(ctx, week, numbers, records, languages);
  if (!(await keep(ctx, week, numbers, pages)) || to.length === 0) return;
  const link = overviewLink(ctx.app);
  const data = { from: week.from, to: week.to, numbers, pages, link };
  await notify(
    ctx,
    SUMMARY_JOB,
    to.map((o) => o.to),
    data,
  );
}

/** The summary's job, on the product's schedule. */
export const summaryJob = (every = SUMMARY_EVERY): JobDef => ({
  name: SUMMARY_JOB,
  every,
  run: (_payload, ctx) => writeSummary(ctx),
});

type Row = InferEntity<typeof AutomationSummary>;

/** A week's summary with its page in the reader's language, if one was written in it. */
function forReader(row: Row, locale: string): WeeklySummary {
  const written = Object.keys(row.pages);
  const match = matchLocale(locale, written);
  const same = written.includes(match) && baseLanguage(match) === baseLanguage(locale);
  return {
    from: row.weekFrom,
    to: row.weekTo,
    numbers: row.numbers,
    writtenAt: row.writtenAt.toISOString(),
    paragraphs: same ? (row.pages[match] ?? null) : null,
  };
}

/** The latest week's summary, for the Overview; null until the first is written. */
export async function latestSummary(ctx: Ctx): Promise<WeeklySummary | null> {
  const [row] = await ctx.em.find(
    AutomationSummary,
    {},
    { orderBy: { weekFrom: 'desc' }, limit: 1 },
  );
  return row ? forReader(row, ctx.locale) : null;
}

export const summaryRoutes = [
  handle(getWeeklySummary, async (_req, ctx) => ({ week: await latestSummary(ctx) })),
];
