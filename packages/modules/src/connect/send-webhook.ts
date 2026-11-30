import { encrypt } from '@buffcore/db';
import { AppError, type Ctx, enqueue, forbidden } from '@buffcore/server';
import { z } from 'zod';
import { checkWebhookUrl, WebhookRefused } from './webhook-address.ts';
import { WebhookDelivery } from './webhook-entity.ts';

const NewWebhook = z.object({
  url: z.url(),
  secret: z.string().min(1),
  event: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z][a-z0-9_.-]*$/i),
  payload: z.unknown(),
});

/** Queue a signed JSON delivery from an extension's handler or job. No subscriptions or screens. */
export async function sendWebhook(
  ctx: Ctx,
  input: z.infer<typeof NewWebhook>,
): Promise<{ id: string }> {
  const checked = NewWebhook.safeParse(input);
  if (!checked.success) throw new AppError('validation_failed');
  const { url, secret, event, payload } = checked.data;
  const target = new URL(url);
  const extension = ctx.extension;
  if (!extension) throw forbidden();
  const grant = ctx.app.composition.extensions.get(extension);
  if (!grant?.hosts.includes(target.hostname.toLowerCase())) throw forbidden();
  try {
    checkWebhookUrl(target, ctx.app.env.APE_ENV);
  } catch (error) {
    if (!(error instanceof WebhookRefused)) throw error;
    throw new AppError('validation_failed', {
      url: ctx.t(`connect.errors.${error.reason}`, { host: target.hostname }),
    });
  }
  const secretBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64').length;
  if (secretBytes < 24 || secretBytes > 64) {
    throw new AppError('validation_failed', { secret: { minBytes: 24, maxBytes: 64 } });
  }
  const request = encrypt(
    JSON.stringify({ url, secret, body: JSON.stringify({ event, payload }) }),
  );
  const delivery = ctx.em.create(WebhookDelivery, {
    extension,
    host: target.hostname.toLowerCase(),
    event,
  });
  await ctx.em.flush();
  await enqueue(ctx, 'connect.deliver_webhook', { id: delivery.id, request });
  return { id: delivery.id };
}
