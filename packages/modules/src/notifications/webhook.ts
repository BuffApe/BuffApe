import type { NotificationStatus } from '@buffcore/contracts/notifications';
import { AppError, type ModuleManifest, notFound, verifyWebhook } from '@buffcore/server';
import { serviceConfig } from '../ops/index.ts';
import { Notification } from './entities.ts';

/** Where Resend posts its delivery events: set this address in Resend's webhook settings. */
export const RESEND_WEBHOOK_PATH = '/v1/webhooks/resend';

/** The events that change a row, and the statuses a row may be in to take each. */
const EVENTS: Readonly<Record<string, { to: NotificationStatus; from: NotificationStatus[] }>> = {
  'email.delivered': { to: 'delivered', from: ['sent'] },
  'email.bounced': { to: 'bounced', from: ['sent', 'delivered'] },
};

interface ResendEvent {
  type?: unknown;
  data?: { email_id?: unknown };
}

function parse(body: string): ResendEvent {
  try {
    return JSON.parse(body) as ResendEvent;
  } catch {
    throw new AppError('bad_request');
  }
}

/** Reject unsigned, malformed and expired requests before asking the host for a secret. */
function hasSvixHeaders(headers: Readonly<Record<string, unknown>>): boolean {
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signature = headers['svix-signature'];
  return (
    typeof id === 'string' &&
    id.trim().length > 0 &&
    typeof timestamp === 'string' &&
    /^\d+$/.test(timestamp) &&
    Math.abs(Date.now() / 1_000 - Number(timestamp)) <= 5 * 60 &&
    typeof signature === 'string' &&
    signature.split(' ').some((part) => /^v1,[A-Za-z0-9+/]{43}=$/.test(part))
  );
}

/**
 * Resend's delivery events, a raw route: the body is checked as it arrived against the webhook
 * secret (a field of the Resend service), then a delivered or bounced event updates the email row
 * with that message ID. Any other event is acknowledged and ignored. Off, or with no secret set,
 * the route isn't there.
 */
export const resendWebhook: NonNullable<ModuleManifest['plugin']> = async (fastify) => {
  // Not awaited: loaded with the rest at `ready`. Awaiting it here loads it early, and then the
  // realtime socket's server never finishes closing.
  fastify.register(async (scope) => {
    // Only inside this scope: keep the body as a string, since a re-serialized body won't verify.
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) =>
      done(null, body),
    );
    scope.post(RESEND_WEBHOOK_PATH, async (request, reply) => {
      const { ctx } = request;
      if (!hasSvixHeaders(request.headers)) throw new AppError('unauthenticated');
      let secret: string | undefined;
      try {
        secret = (await serviceConfig(ctx, 'resend', ['webhookSecret']))?.webhookSecret;
      } catch {
        throw new AppError('unauthenticated');
      }
      if (!secret) throw notFound();
      const body = typeof request.body === 'string' ? request.body : '';
      if (!verifyWebhook('svix', { headers: request.headers, body }, secret)) {
        throw new AppError('unauthenticated');
      }
      const event = parse(body);
      const change = typeof event.type === 'string' ? EVENTS[event.type] : undefined;
      const messageId = event.data?.email_id;
      if (change && typeof messageId === 'string') {
        await ctx.em.nativeUpdate(
          Notification,
          { messageId, channel: 'email', status: { $in: change.from } },
          { status: change.to, updatedAt: new Date() },
        );
      }
      return reply.status(204).send();
    });
  });
};
