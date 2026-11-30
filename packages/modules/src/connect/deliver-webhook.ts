import { decrypt } from '@buffcore/db';
import { type Ctx, type JobDef, outbound, signWebhook } from '@buffcore/server';
import { WebhookRefused, webhookAddress } from './webhook-address.ts';
import { WebhookDelivery } from './webhook-entity.ts';

/** Request data is encrypted in the queue, and disappears with its successful job. */
interface QueuedWebhook {
  id: string;
  request: string;
}

async function send(request: string, id: string, ctx: Ctx, extension: string): Promise<number> {
  const { url, secret, body } = JSON.parse(decrypt(request)) as {
    url: string;
    secret: string;
    body: string;
  };
  const response = await outbound({ ...ctx, extension }).request({
    method: 'POST',
    url,
    body,
    headers: { 'content-type': 'application/json', ...signWebhook(body, secret, id) },
    retries: 0,
    redirect: 'error',
    address: await webhookAddress(new URL(url), ctx.app.env.APE_ENV),
  });
  return response.status;
}

async function deliver(payload: unknown, ctx: Ctx): Promise<void> {
  const { id, request } = payload as QueuedWebhook;
  // These writes describe attempts, even when the queue rolls back a failed try.
  const em = ctx.app.orm.em.fork();
  const delivery = await em.findOneOrFail(WebhookDelivery, { id });
  if (delivery.deliveredAt) return;
  await em.execute(
    'update connect_webhook_deliveries set attempts = attempts + 1, last_status = null, last_attempt_at = now() where id = ?',
    [id],
  );
  let status: number | null = null;
  try {
    status = await send(request, id, ctx, delivery.extension);
  } catch (error) {
    if (error instanceof WebhookRefused) {
      ctx.log.warn(
        { webhook: { id, host: delivery.host, reason: error.reason } },
        ctx.t(`connect.errors.${error.reason}`, { host: delivery.host }),
      );
      // A permanent refusal completes the queue job, leaving this attempt undelivered.
      return;
    }
    // A transport error can contain a URL, request body or secret. Never pass it to job reports.
    throw new Error(ctx.t('connect.errors.webhookDeliveryFailed'));
  }
  await em.nativeUpdate(
    WebhookDelivery,
    { id },
    {
      lastStatus: status,
      deliveredAt: status >= 200 && status < 300 ? new Date() : null,
    },
  );
  if (status < 200 || status >= 300) throw new Error(ctx.t('connect.errors.webhookDeliveryFailed'));
}

export const webhookJob: JobDef = { name: 'connect.deliver_webhook', run: deliver };
