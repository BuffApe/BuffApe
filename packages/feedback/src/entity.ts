import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';
import type { FeedbackItem } from './contract.ts';

/** One piece of feedback: who sent it, in which account, in their words; closed once handled. */
export const FeedbackEntity = defineEntity({
  name: 'FeedbackItem',
  tableName: 'feedback_items',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    /** The member who sent it. */
    userId: p.uuid().index(),
    feedbackText: p.text(),
    sentAt: p.datetime().onCreate(() => new Date()),
    closedAt: p.datetime().nullable(),
  },
});
// A person's own words: redacted from logs, and declared in the extension's `reads`.
markSensitive('FeedbackItem', { feedbackText: 'content' });

export const toItem = (row: {
  id: string;
  feedbackText: string;
  sentAt: Date;
  closedAt?: Date | null;
}): FeedbackItem => ({
  id: row.id,
  text: row.feedbackText,
  sentAt: row.sentAt.toISOString(),
  closedAt: row.closedAt ? row.closedAt.toISOString() : null,
});
