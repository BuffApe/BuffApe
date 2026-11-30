import {
  AppError,
  type Ctx,
  type ModuleManifest,
  notFound,
  type ServiceFields,
} from '@buffcore/server';
import { serviceConfig } from '../ops/index.ts';
import {
  handOver,
  refuseInbound,
  type ProviderSource as Source,
  unavailable,
} from './inbound-delivery.ts';
import { fromPost, fromSes, INBOUND_MAX_BYTES, proves, Unacceptable } from './inbound-source.ts';
import { readSnsMessage, SNS_BODY_MAX } from './sns-message.ts';
import { confirmSubscription, SnsRefusal, SnsUnavailable, verifySns } from './sns-verify.ts';

/**
 * Inbound mail, the seam (docs/plans/inbound-email.md): `POST /v1/inbound/ses` and
 * `POST /v1/inbound/post`, each there only while the `inbound` service is on with that source.
 * Nothing is read before the proof; a proved mail is handed once to `onInboundMail`.
 */
export const INBOUND_PATH = '/v1/inbound';
export { inboundLimits } from './inbound-delivery.ts';

const unacceptable = () =>
  new AppError({
    code: 'inbound_refused',
    status: 422,
    messageKey: 'notifications.inbound.refused',
  });

/** The service's fields while it is on with this source: else 404 (off, or the other source). */
async function configOf(ctx: Ctx, source: Source): Promise<ServiceFields> {
  let fields: ServiceFields | null;
  try {
    fields = await serviceConfig(ctx, 'inbound', ['source', 'topicArn', 'sharedSecret']);
  } catch {
    throw unavailable();
  }
  if (!fields || fields.source !== source) throw notFound();
  return fields;
}

/** A refusal after the proof is answered with one fixed sentence. */
async function accept(ctx: Ctx, service: Source, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof Unacceptable)) throw error;
    await refuseInbound(ctx, service, error.kind);
    throw unacceptable();
  }
}

/** SNS's signature and topic, as SES-2 checks them; only then is anything of the message read. */
async function verifiedSns(ctx: Ctx, topicArn: string, body: unknown) {
  const message = readSnsMessage(body);
  if (typeof message === 'string') {
    ctx.log.warn({ sns: { reason: 'shape' } }, 'sns message refused');
    throw new AppError('unauthenticated');
  }
  try {
    await verifySns(ctx.app, message, topicArn);
    if (message.Type === 'SubscriptionConfirmation') {
      await confirmSubscription(ctx.app, message, topicArn);
    }
  } catch (error) {
    if (error instanceof SnsRefusal) {
      ctx.log.warn({ sns: { reason: error.reason, type: message.Type } }, 'sns message refused');
      throw new AppError('unauthenticated');
    }
    if (error instanceof SnsUnavailable) {
      ctx.log.warn({ sns: { reason: 'unavailable', type: message.Type } }, 'sns not checked');
      throw unavailable();
    }
    throw error;
  }
  return message;
}

/**
 * The two inbound routes, raw: each in its own scope, so each has its own body ceiling and reads
 * the body as bytes (`post`) or text (`ses`), never as parsed JSON.
 */
export const inboundRoutes: NonNullable<ModuleManifest['plugin']> = async (fastify) => {
  // Not awaited, like the webhooks: loaded with the rest at `ready`.
  fastify.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    scope.post(
      `${INBOUND_PATH}/post`,
      {
        bodyLimit: INBOUND_MAX_BYTES,
        // Before the body is read, and after the server's rate limit: that limit's hook is added
        // to onRequest after a route's own, so a refusal there would never be counted. The
        // service, then the shared secret in a header only.
        preParsing: async (request) => {
          const { ctx } = request;
          const { sharedSecret } = await configOf(ctx, 'post');
          if (!sharedSecret || !proves(request.headers['x-inbound-secret'], sharedSecret)) {
            ctx.log.warn({ inbound: { service: 'post', reason: 'secret' } }, 'inbound refused');
            throw new AppError('unauthenticated');
          }
        },
      },
      async (request, reply) => {
        const { ctx } = request;
        await accept(ctx, 'post', () =>
          handOver(ctx, 'post', fromPost(request.headers, request.body)),
        );
        return reply.status(204).send();
      },
    );
  });
  fastify.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    // The service is checked before the body is read, as `post`'s is.
    const preParsing = async (request: { ctx: Ctx }) => {
      if (!(await configOf(request.ctx, 'ses')).topicArn) throw notFound();
    };
    scope.post(
      `${INBOUND_PATH}/ses`,
      { bodyLimit: SNS_BODY_MAX, preParsing },
      async (request, reply) => {
        const { ctx } = request;
        const { topicArn } = await configOf(ctx, 'ses');
        if (!topicArn) throw notFound();
        const message = await verifiedSns(ctx, topicArn, request.body);
        if (message.Type === 'Notification') {
          await accept(ctx, 'ses', async () => {
            const arrived = fromSes(message.Message);
            if (arrived === 'ignored')
              ctx.log.info({ inbound: { ignored: 'ses' } }, 'inbound ignored');
            else await handOver(ctx, 'ses', arrived);
          });
        }
        return reply.status(204).send();
      },
    );
  });
};
