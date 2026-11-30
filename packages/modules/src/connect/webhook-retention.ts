import { onRetention } from '../privacy/index.ts';
import { daysAgo } from '../shared/privacy.ts';
import { WebhookDelivery } from './webhook-entity.ts';

/** Delivery metadata expires through privacy's existing daily retention hook. */
export const retainWebhookDeliveries = onRetention.add(async (ctx) => {
  await ctx.em.nativeDelete(WebhookDelivery, { createdAt: { $lt: daysAgo(30) } });
});
