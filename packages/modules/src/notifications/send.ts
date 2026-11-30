import type { NotificationStatus } from '@buffcore/contracts/notifications';
import type { InferEntity } from '@buffcore/db';
import { type EmailTemplate, renderEmail } from '@buffcore/emails';
import type { T } from '@buffcore/i18n';
import { ACCOUNT_ID, type Ctx, type JobDef, redactText, sendMail } from '@buffcore/server';
import { Notification } from './entities.ts';
import { kindsOf, type NotificationKind, textOf } from './kinds.ts';
import { sendPush as pushPoint } from './points.ts';
import { addressOf } from './recipients.ts';

/** The job that sends one email or push row; `notify` queues it, delayed for quiet hours. */
export const SEND_JOB = 'notifications.send';

type Row = InferEntity<typeof Notification>;

/** What became of a send: the row's new status, why it failed, the provider's message ID. */
interface Outcome {
  status: NotificationStatus;
  reason?: string | undefined;
  messageId?: string | null;
}

/** The job's key, the same on every try: the provider's idempotency key, so a retry sends once. */
const onceOf = (ctx: Ctx) => (ctx.job ? { idempotencyKey: ctx.job.key } : {});

/** Through `sendMail`: the email service that's on (`server.sendMail`), else the outbox. */
async function sendEmail(ctx: Ctx, row: Row, kind: NotificationKind, t: T): Promise<Outcome> {
  const address = await addressOf(ctx.em, row.recipientId);
  if (!address) return { status: 'failed', reason: 'no_address' };
  const template = kind.email as EmailTemplate<unknown>;
  const email = await renderEmail(template, row.renderData, {
    t,
    locale: row.locale,
    productName: ctx.app.product.name,
  });
  // the row's account, when it is an account ID: Amazon SES gives each account its own tenant
  const account = row.accountId && ACCOUNT_ID.test(row.accountId) ? { account: row.accountId } : {};
  const mail = { to: address, ...email, template: template.key, ...account, ...onceOf(ctx) };
  const messageId = await sendMail(ctx.app, mail);
  return { status: 'sent', messageId };
}

/** Through `sendPush` (the `push` feature answers); with no answer, it isn't sent. */
async function sendPush(ctx: Ctx, row: Row, kind: NotificationKind, t: T): Promise<Outcome> {
  const outcome = await pushPoint.call(ctx.app, ctx, {
    notificationId: row.id,
    to: { kind: row.recipientKind, id: row.recipientId },
    ...textOf(kind, row.renderData, t, 'push'),
    ...onceOf(ctx),
  });
  return outcome ?? { status: 'failed', reason: 'no_push_service' };
}

/** Render in the language on the row, and send by its channel. */
async function send(ctx: Ctx, row: Row): Promise<Outcome> {
  const kind = kindsOf(ctx.app).get(row.kind);
  if (!kind) return { status: 'failed', reason: 'unknown_kind' };
  const t = ctx.app.i18n.forLocale(row.locale);
  try {
    return row.channel === 'email'
      ? await sendEmail(ctx, row, kind, t)
      : await sendPush(ctx, row, kind, t);
  } catch (error) {
    // A provider's refusal is the row's reason, kept short and free of addresses.
    const reason = redactText(error instanceof Error ? error.message : String(error)).slice(0, 300);
    ctx.log.warn({ notification: { id: row.id, channel: row.channel, reason } }, 'not sent');
    return { status: 'failed', reason };
  }
}

/**
 * Send one email or push row still waiting, and record what became of it: the send job's work, or
 * `notify`'s with `direct`, which doesn't wait for the queue.
 */
export async function deliver(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.em.findOne(Notification, { id });
  if (!row || (row.status !== 'queued' && row.status !== 'held')) return;
  const outcome = await send(ctx, row);
  row.status = outcome.status;
  row.reason = outcome.reason ?? null;
  row.messageId = outcome.messageId ?? null;
  row.renderData = null;
  await ctx.em.flush();
}

export const sendJob: JobDef = {
  name: SEND_JOB,
  run: (payload, ctx) => deliver(ctx, (payload as { id: string }).id),
};
