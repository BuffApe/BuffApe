import { defineEntity, p, primaryId } from '@buffcore/db';

/** Delivery metadata only. The queue holds the encrypted request until delivery finishes. */
export const WebhookDelivery = defineEntity({
  name: 'ConnectWebhookDelivery',
  tableName: 'connect_webhook_deliveries',
  properties: {
    id: primaryId(),
    extension: p.text(),
    host: p.text(),
    event: p.text(),
    attempts: p.integer().default(0),
    lastStatus: p.integer().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    lastAttemptAt: p.datetime().nullable(),
    deliveredAt: p.datetime().nullable(),
  },
});
