import { AppError, type Ctx, type ModuleManifest, notFound } from '@buffcore/server';
import { insertEvents } from '../events/index.ts';
import { serviceConfig } from '../ops/index.ts';
import { Notification } from './entities.ts';
import {
  readSesEvent,
  readSnsMessage,
  type SesEvent,
  SNS_BODY_MAX,
  type SnsMessage,
} from './sns-message.ts';
import { confirmSubscription, SnsRefusal, SnsUnavailable, verifySns } from './sns-verify.ts';

/**
 * Where Amazon SNS posts SES's events: subscribe the topic to this address, and set the topic's
 * ARN on the `ses` service. The decisions behind it: docs/plans/ses-email.md, slice 2.
 */
export const SES_WEBHOOK_PATH = '/v1/webhooks/ses';

/** SNS could not be checked just now: a 5xx, so SNS sends the message again. */
const unavailable = () =>
  new AppError({ code: 'unavailable', status: 503, messageKey: 'notifications.sns.unavailable' });

type Marked = Exclude<SesEvent, { kind: 'other' | 'unreadable' }>;

/**
 * What an event does to a row, as Resend's does: a delivery marks a sent row delivered, a bounce
 * marks a sent or delivered row bounced with a fixed reason. A complaint leaves the row as it is
 * (the mail was delivered; it only becomes an event).
 */
function change(event: Marked) {
  if (event.kind === 'delivered') return { to: 'delivered', from: ['sent'], reason: null } as const;
  if (event.kind === 'bounced') {
    return {
      to: 'bounced',
      from: ['sent', 'delivered'],
      reason: `bounce:${event.bounce}`,
    } as const;
  }
  return undefined;
}

/**
 * Mark the email row with this provider message ID and record one event about it, in one
 * transaction. The event's ID is the SNS message ID, so the same message again records nothing
 * and queues no subscriber; the row's guarded update changes nothing a second time either.
 */
async function recordRow(ctx: Ctx, message: SnsMessage, event: Marked): Promise<void> {
  await ctx.em.transactional(async (em) => {
    const row = await em.findOne(Notification, { messageId: event.messageId, channel: 'email' });
    // the row's account, else the `bc-account` tag our own send put on the mail (a mail sent with
    // `sendMail` directly has no row, so no subject: the account is then also a prop)
    const accountId = row?.accountId ?? event.account;
    if (!row && !accountId) return;
    const next = change(event);
    if (row && next) {
      // every row with this provider message ID, as Resend's webhook does
      await em.nativeUpdate(
        Notification,
        { messageId: event.messageId, channel: 'email', status: { $in: [...next.from] } },
        {
          status: next.to,
          updatedAt: new Date(),
          ...(next.reason === null ? {} : { reason: next.reason }),
        },
      );
    }
    await insertEvents({ ...ctx, em }, [
      {
        id: message.MessageId,
        name: `email_${event.kind}`,
        at: new Date(message.Timestamp),
        props: {
          ...(event.kind === 'bounced' ? { kind: event.bounce } : {}),
          ...(accountId ? { account: accountId } : {}),
        },
        ...(row ? { subject: { type: 'notification', id: row.id } } : {}),
        ...(accountId ? { accountId } : {}),
        surface: 'api',
        appVersion: ctx.app.env.APE_RELEASE,
        platform: 'api',
        locale: ctx.locale,
      },
    ]);
  });
}

/** A verified notification: the event inside, acted on only when it is one of the closed list. */
async function handleNotification(ctx: Ctx, message: SnsMessage): Promise<void> {
  const event = readSesEvent(message.Message);
  if (event.kind === 'other' || event.kind === 'unreadable') {
    ctx.log.info({ sns: { ignored: event.kind } }, 'sns event ignored');
  } else {
    await recordRow(ctx, message, event);
  }
}

/**
 * SES's delivery events through SNS, a raw route: SNS posts JSON as `text/plain`, so the body is
 * kept as it arrived. Off, or with no topic ARN set, the route isn't there; otherwise a message is
 * acted on only after its signature, topic and age are checked.
 */
export const sesWebhook: NonNullable<ModuleManifest['plugin']> = async (fastify) => {
  // Not awaited, like Resend's: loaded with the rest at `ready`.
  fastify.register(async (scope) => {
    for (const type of ['text/plain', 'application/json']) {
      scope.addContentTypeParser(type, { parseAs: 'string' }, (_req, body, done) =>
        done(null, body),
      );
    }
    scope.post(SES_WEBHOOK_PATH, { bodyLimit: SNS_BODY_MAX }, async (request, reply) => {
      const { ctx } = request;
      let topicArn: string | undefined;
      try {
        topicArn = (await serviceConfig(ctx, 'ses', ['topicArn']))?.topicArn;
      } catch {
        throw unavailable();
      }
      if (!topicArn) throw notFound();
      const message = readSnsMessage(request.body);
      if (message === 'json') throw new AppError('bad_request');
      if (message === 'shape') {
        ctx.log.warn({ sns: { reason: 'shape' } }, 'sns message refused');
        throw new AppError('unauthenticated');
      }
      try {
        await verifySns(ctx.app, message, topicArn);
        if (message.Type === 'SubscriptionConfirmation') {
          await confirmSubscription(ctx.app, message, topicArn);
        } else if (message.Type === 'Notification') {
          await handleNotification(ctx, message);
        }
      } catch (error) {
        if (error instanceof SnsRefusal) {
          ctx.log.warn(
            { sns: { reason: error.reason, type: message.Type } },
            'sns message refused',
          );
          throw new AppError('unauthenticated');
        }
        if (error instanceof SnsUnavailable) {
          ctx.log.warn({ sns: { reason: 'unavailable', type: message.Type } }, 'sns not checked');
          throw unavailable();
        }
        throw error;
      }
      return reply.status(204).send();
    });
  });
};
