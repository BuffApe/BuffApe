import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

export const PartOffer = defineEntity({
  name: 'PartOffer',
  tableName: 'part_offers',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    offeredBy: p.uuid(),
    partType: p.text(),
    partId: p.text(),
    offerEmail: p.text().columnType('citext'),
    offerTokenHash: p.text().unique(),
    expiresAt: p.datetime(),
    createdAt: p.datetime().onCreate(() => new Date()),
    acceptedAt: p.datetime().nullable(),
    revokedAt: p.datetime().nullable(),
    toAccountId: p.uuid().nullable(),
  },
});
markSensitive('PartOffer', { offerEmail: 'contact', offerTokenHash: 'secret' });
