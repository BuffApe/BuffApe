import type { NotificationChannel } from '@buffcore/contracts/notifications';
import { type EntityManager, uuidv7 } from '@buffcore/db';
import {
  type Ctx,
  enqueue,
  forbidden,
  has,
  type NotificationRecipient,
  requireSystemFlowAccount,
} from '@buffcore/server';
import { findProfiles } from '../profiles/index.ts';
import { Notification } from './entities.ts';
import {
  channelsOf,
  mayTurnOff,
  type NotificationKind,
  notificationKind,
  textOf,
} from './kinds.ts';
import { type Recipient, recipientOf, storedKind } from './recipients.ts';
import { deliver, SEND_JOB } from './send.ts';
import { isOff, quietUntil } from './settings.ts';

const NOTIFY = 'notifications.notify';

export interface NotifyOptions {
  /**
   * The profile the message is about: a device recipient gets it in that profile's language, and
   * the rows keep it (privacy).
   */
  profileId?: string;
  /**
   * Send email and push now, in this process, not through the send job: for notices that can't
   * wait for the worker (the API's watch of the processes that run jobs). A push held for quiet
   * hours still waits for the job. Inside a transaction all sends wait for its commit.
   */
  direct?: boolean;
}

/** What one message needs to make its rows. */
interface Message {
  kind: NotificationKind;
  data: Record<string, unknown>;
  profileId: string | null;
  now: Date;
}

/** The channels a recipient gets: none they turned off (when they may), no email to a device. */
function channelsFor(ctx: Ctx, kind: NotificationKind, who: Recipient): NotificationChannel[] {
  return channelsOf(ctx.app, kind).filter(
    (channel) =>
      !(channel === 'email' && who.to.kind === 'device') &&
      !(mayTurnOff(kind) && isOff(who.settings, kind.key, channel)),
  );
}

/**
 * One recipient's rows. An in-app row is written as sent, in their language; email and push wait
 * for the send job, push held until their quiet hours end unless the kind is urgent.
 */
function rowsFor(ctx: Ctx, em: EntityManager, message: Message, who: Recipient) {
  const { kind, data, profileId, now } = message;
  const jobs: { id: string; delay: number }[] = [];
  const ids: string[] = [];
  const base = {
    kind: kind.key,
    recipientKind: storedKind(who.to.kind),
    recipientId: who.to.id,
    accountId: who.accountId,
    profileId,
    locale: who.locale,
  };
  for (const channel of channelsFor(ctx, kind, who)) {
    const id = uuidv7();
    ids.push(id);
    if (channel === 'in-app') {
      const text = textOf(kind, data, ctx.app.i18n.forLocale(who.locale), 'in-app');
      const { title: inAppTitle, body: inAppBody, link = null } = text;
      em.create(Notification, {
        id,
        ...base,
        channel,
        status: 'sent',
        inAppTitle,
        inAppBody,
        link,
      });
      continue;
    }
    const until =
      channel === 'push' && !kind.urgent ? quietUntil(now, who.settings.quietHours) : null;
    const status = until ? 'held' : 'queued';
    em.create(Notification, { id, ...base, channel, status, renderData: data });
    jobs.push({ id, delay: until ? until.getTime() - now.getTime() : 0 });
  }
  return { ids, jobs };
}

/**
 * Send a kind of message to one or more recipients, each in their own language, by the kind's
 * channels, as each person's settings allow. Refuses any recipient whose kind the kind doesn't
 * name (the recipient policy) before sending anything; a recipient that no longer exists gets
 * nothing. `data` is what the kind's email and text render from: JSON, held on the rows until
 * sent. Rows and send jobs use `ctx.em`, committing or rolling back with the caller.
 * Answers the IDs of the rows written.
 */
export async function notify(
  ctx: Ctx,
  kindKey: string,
  to: NotificationRecipient | readonly NotificationRecipient[],
  data: Record<string, unknown> = {},
  options: NotifyOptions = {},
): Promise<string[]> {
  const accountId = requireSystemFlowAccount(ctx.app, NOTIFY, ctx);
  const kind = notificationKind(ctx.app, kindKey);
  const recipients = Array.isArray(to) ? to : [to as NotificationRecipient];
  const refused = recipients.find((r) => !kind.to.includes(r.kind));
  if (refused) throw forbidden({ notificationKind: kind.key, recipient: refused.kind });
  const em = ctx.em;
  const message: Message = { kind, data, profileId: options.profileId ?? null, now: new Date() };
  if (
    accountId &&
    message.profileId &&
    (!has(ctx.app, 'profiles') ||
      !(await findProfiles(em, [message.profileId], { accountId, live: true })).length)
  ) {
    throw forbidden();
  }
  const people: Recipient[] = [];
  for (const r of recipients) {
    const who = await recipientOf(ctx, em, r, message.profileId);
    if (!who) {
      ctx.log.warn({ notification: { kind: kind.key, recipient: r } }, 'no such recipient');
      continue;
    }
    if (accountId && who.accountId !== accountId) throw forbidden();
    people.push(who);
  }
  requireSystemFlowAccount(ctx.app, NOTIFY, ctx);
  const ids: string[] = [];
  const jobs: { id: string; delay: number }[] = [];
  for (const who of people) {
    const rows = rowsFor(ctx, em, message, who);
    ids.push(...rows.ids);
    jobs.push(...rows.jobs);
  }
  await em.flush();
  for (const job of jobs) {
    requireSystemFlowAccount(ctx.app, NOTIFY, ctx);
    if (options.direct && !em.isInTransaction() && !job.delay) await deliver(ctx, job.id);
    else await enqueue(ctx, SEND_JOB, { id: job.id }, { key: job.id, delay: job.delay });
  }
  return ids;
}
