import { type NoDraftReason, replyToReport } from '@buffcore/contracts/inbox';
import { marksFor } from '@buffcore/db';
import type { App, Ctx, JobDef, PurposeDef } from '@buffcore/server';
import { openReport, REPORT, updateDetail } from '../inbox/index.ts';
import { ruleFor } from '../rules/index.ts';
import {
  drafting,
  lockDraft,
  proposeReply,
  queueDraft,
  Reply,
  receivesReplies,
  replyInput,
  writeReply,
} from './draft-helpers.ts';

/**
 * Drafted replies (AUTOMATION.md): a report that lands in Support queues a job, and one call of
 * `support.draft_reply` writes the reply from the report and the product's support playbook, in
 * the reporter's language. It is proposed as `inbox.reply_to_report`, so it meets that action's
 * rule for agents: by default it waits in AI drafts (Draft) for a person to edit and send. Only when the purpose's class `receives` what a report
 * holds: otherwise no model sees the report, and it waits for a person to reply or close it.
 * Where no draft comes, the report's item says why (`detail.noDraft`, `NO_DRAFT_REASONS`).
 */

export const DRAFT_REPLY = 'support.draft_reply';
export const DRAFT_JOB = 'automation.draft_reply';
export const REPLY_ACTION = 'inbox.reply_to_report';

const INSTRUCTIONS = `You draft the reply a business sends to a person who reported a problem in its app. A person on the team reads and edits every draft before it is sent.
Follow the support playbook you are given. Write only the reply: short, kind and plain, in the reporter's language.
Never promise a date or a fix. Never ask for a password, a code or payment details. Never repeat anything personal the person wrote.
When the playbook says to leave a report to a person, or you can't reply well, answer null for the reply.
For rule, quote the one playbook line you followed most, word for word, with the playbook's title; null when there is no playbook.`;

export const draftReplyPurpose = (cls: string): PurposeDef => ({
  key: DRAFT_REPLY,
  class: cls,
  kind: 'call',
  description:
    "Drafts the reply to a report in Support from the product's support playbook, in the reporter's language. It waits in AI drafts for a person to edit and send.",
  instructions: { v1: INSTRUCTIONS },
  output: Reply,
  // AI off, capped or failing: no draft, and the report waits for a person.
  fallback: () => null,
});

/** What a report holds that a model would see: the sensitive kinds of its marked fields. */
const reportHolds = () => [...new Set(Object.values(marksFor('ProblemReport')))];

/** Whether replies may be drafted here: the purpose's class receives everything a report holds. */
export function draftsReplies(app: App): boolean {
  return receivesReplies(app, reportHolds());
}

/** Why no draft waits for the report's item, or no longer (`null`, a draft came). */
export const noDraft = (ctx: Pick<Ctx, 'em'>, itemId: string, why: NoDraftReason | null) =>
  updateDetail(ctx, itemId, { noDraft: why }, why ? REPORT : undefined);

/** A report landed in Support: queue its reply only when the class may see it. */
export const draftOnReport = async (ctx: Ctx, { itemId }: { itemId: string }): Promise<void> => {
  if (!draftsReplies(ctx.app)) return void (await noDraft(ctx, itemId, 'kept'));
  await queueDraft(ctx, itemId, DRAFT_JOB);
};

type Report = NonNullable<Awaited<ReturnType<typeof openReport>>>;

/** The reply in the report's language, or null when AI didn't write one or left it to a person. */
async function write(ctx: Ctx, report: Report): Promise<Reply | null> {
  const personId = report.userId ?? report.profileId;
  return writeReply(
    ctx,
    DRAFT_REPLY,
    {
      language: report.locale,
      category: report.category,
      reportText: report.reportText,
    },
    { locale: report.locale, ...(personId ? { personId } : {}) },
  );
}

/**
 * Draft the reply to a report still open in Support, unless its action's rule refuses an agent
 * (its dial is Off). Answers why no draft came, or null when one waits or the reply ran (or the
 * report is gone or closed).
 */
async function draftReply(ctx: Ctx, itemId: string): Promise<NoDraftReason | null> {
  const report = await openReport(ctx, itemId);
  if (!report) return null;
  const call = { action: REPLY_ACTION, mark: replyToReport.action, input: replyInput(itemId) };
  if ((await ruleFor(ctx, call, 'agents')).do === 'refuse') return 'off';
  const reply = await write(ctx, report);
  if (!reply?.reply) return 'declined';
  return proposeReply(ctx, DRAFT_REPLY, REPLY_ACTION, itemId, reply);
}

/** The draft's job: after the report commits, write and propose the reply; drafting ends either way. */
export const draftReplyJob: JobDef = {
  name: DRAFT_JOB,
  async run(payload, ctx) {
    const { itemId } = payload as { itemId: string };
    await lockDraft(ctx.em, itemId);
    try {
      await noDraft(ctx, itemId, await draftReply(ctx, itemId));
    } finally {
      await drafting(ctx, itemId, false);
    }
  },
};
