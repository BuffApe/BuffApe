import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

export const ItemEntity = defineEntity({
  name: '{{Key}}Item',
  tableName: '{{key}}_items',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    title: p.text(),
  },
});
markSensitive('{{Key}}Item', { title: 'content' });
