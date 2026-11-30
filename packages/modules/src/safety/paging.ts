import { FLAG_SEVERITIES, type FlagSeverity } from '@buffcore/contracts/inbox';
import type { EntityManager } from '@buffcore/db';
import { flagPage } from '@buffcore/emails';
import type { T } from '@buffcore/i18n';
import {
  type Actor,
  type App,
  type Ctx,
  enqueue,
  type JobDef,
  type NotificationKindDef,
  type NotificationRecipient,
} from '@buffcore/server';
import { auditCount } from '../audit/index.ts';
import { activeOperators } from '../identity/index.ts';
import {
  findItemByDisplayId,
  type InboxItemRow,
  type OpenedItem,
  updateDetail,
} from '../inbox/index.ts';
import { notify } from '../notifications/index.ts';
import { safetyConfig } from './config.ts';

/**
 * Paging (PRIVACY_SECURITY.md#safety-flags): a flag at or above the product's `pageAt` pages every
 * active Owner by email and push, past quiet hours and settings, once it commits; and once more
 * after 15 minutes if nobody touched it. Of the flag, a page holds only its severity and display
 * ID (and a link made of it): nothing else reaches the message, the job's payload or a log. The
 * message kind and the job keep the names they had in the inbox, so pages queued or logged before
 * F2.5 still go and still read.
 */

/** The message kind, and the job that sends it. */
export const PAGE = 'inbox.page';
export const PAGE_JOB = 'inbox.page_owners';
/** How long a flag waits untouched before its Owners are paged again, once. */
export const AGAIN_MINUTES = 15;

/** What a page says. `minutes` is set on the second page: how long the flag waited untouched. */
type PageData = { severity: FlagSeverity; displayId: string; link: string; minutes: number | null };

/** The job's payload: the flag by its display ID, and whether this is the second page. */
type PageJob = { displayId: string; again?: true };

/** Whether a flag of this severity pages, given the product's `pageAt`. */
export const pages = (severity: FlagSeverity, pageAt: FlagSeverity): boolean =>
  FLAG_SEVERITIES.indexOf(severity) >= FLAG_SEVERITIES.indexOf(pageAt);

/**
 * The flag in Safety, as a full URL (push services open only those), by its item's ID as the
 * console's inbox addresses items: a record ID, never anything about the person.
 */
export const pageLink = (app: App, itemId: string): string =>
  `${app.env.APE_ADMIN_URL.replace(/\/+$/, '')}/inbox/safety?item=${itemId}`;

/** The push text, in the Owner's language. */
const pageText = (data: PageData, t: T) => ({
  title: t(data.minutes === null ? 'safety.page.title' : 'safety.page.againTitle', data),
  body: t(data.minutes === null ? 'safety.page.body' : 'safety.page.againBody', data),
  link: data.link,
});

/** Safety's message kind: a page reaches operators, can't be turned off, isn't held. */
export const pageKinds: Record<string, NotificationKindDef> = {
  [PAGE]: {
    description: 'Pages every active Owner about a safety flag at or above the product’s pageAt.',
    label: 'safety.notifications.page',
    to: ['operator'],
    channels: ['email', 'push'],
    optional: false,
    urgent: true,
    email: flagPage,
    text: pageText,
  },
};

/**
 * A lock on the flag's page. Taken in the raiser's transaction, it is held until that commits or
 * rolls back; the job takes it before reading the flag, so it waits for the commit.
 */
const lockPage = (em: EntityManager, displayId: string) =>
  em.execute('select pg_advisory_xact_lock(hashtext(?))', [`inbox_page:${displayId}`]);

/** Pages run as the system, so the queue keeps nothing of who raised the flag. */
const SYSTEM: Actor = { kind: 'system', id: 'system' };

/**
 * The flag kind's `opened`, in the transaction that opened it (a raised flag, or a report that
 * landed as one): when the severity pages, queue the page. It goes as soon as the flag commits,
 * and never for one that rolled back.
 */
export async function pageLater(ctx: Ctx, flag: OpenedItem): Promise<void> {
  if (!flag.severity || !pages(flag.severity, safetyConfig(ctx.app).pageAt)) return;
  await lockPage(ctx.em, flag.displayId);
  const job: PageJob = { displayId: flag.displayId };
  await enqueue({ ...ctx, actor: SYSTEM }, PAGE_JOB, job, { key: flag.displayId });
}

/**
 * Untouched (an open flag): unassigned, and nobody opened, assigned or decided it. Each of those
 * writes an audit row about the item, so any successful one counts, even an assignment undone.
 */
async function untouched(ctx: Ctx, flag: InboxItemRow): Promise<boolean> {
  if (flag.assigneeId) return false;
  const seen = await auditCount(ctx.em, { objectType: 'item', objectId: flag.id, result: 'ok' });
  return seen === 0;
}

/**
 * Page every active Owner, each in their language, then note on the flag who and when
 * (`detail.paged`, for its page in the console). With no active Owner, the job fails, which
 * reaches Operations › Errors.
 */
async function pageOwners(ctx: Ctx, flag: InboxItemRow, minutes: number | null): Promise<void> {
  const owners = await activeOperators(ctx.em, { role: 'owner' });
  if (owners.length === 0) throw new Error(`No active Owner to page about ${flag.displayId}`);
  const to = owners.map((o): NotificationRecipient => ({ kind: 'operator', id: o.userId }));
  const { displayId } = flag;
  const severity = flag.severity as FlagSeverity;
  const data: PageData = { severity, displayId, link: pageLink(ctx.app, flag.id), minutes };
  await notify(ctx, PAGE, to, data);
  const paged = { at: new Date().toISOString(), to: owners.map((o) => o.userId) };
  await updateDetail(ctx, flag.id, { paged });
}

/**
 * The page. The first queues the second before it sends, so the second still comes if sending
 * fails; one job per key, so the second is queued once. A flag that is gone (rolled back) or
 * decided pages nobody.
 */
export const pageJob: JobDef = {
  name: PAGE_JOB,
  async run(payload, ctx) {
    const { displayId, again } = payload as PageJob;
    await lockPage(ctx.em, displayId);
    const flag = await findItemByDisplayId(ctx, displayId);
    if (flag?.status !== 'open') return;
    if (again) {
      if (await untouched(ctx, flag)) await pageOwners(ctx, flag, AGAIN_MINUTES);
      return;
    }
    const next: PageJob = { displayId, again: true };
    const delay = AGAIN_MINUTES * 60_000;
    await enqueue(ctx, PAGE_JOB, next, { key: `${displayId}:again`, delay });
    await pageOwners(ctx, flag, null);
  },
};
