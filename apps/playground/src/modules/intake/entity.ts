import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/** The playground's one intake form. Contacts are read live from identity, never copied. */
export const IntakeAnswer = defineEntity({
  name: 'IntakeAnswer',
  tableName: 'intake_answers',
  uniques: [{ properties: ['accountId', 'userId'] }],
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    userId: p.uuid(),
    frequency: p.enum(['weekly', 'monthly', 'rarely'] as const),
  },
});

// The read's joined projection uses unique names so logs redact these fields everywhere.
markSensitive('IntakeAnswer', { intakeMemberName: 'contact', intakeMemberAddress: 'contact' });
