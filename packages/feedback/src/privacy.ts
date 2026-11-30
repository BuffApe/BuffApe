import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onExportAccount,
} from '@buffcore/modules/privacy';
import type { Ctx } from '@buffcore/server';
import { FeedbackEntity, toItem } from './entity.ts';

/**
 * Feedback's part of privacy, which an extension with tables must answer: an account's export holds
 * the feedback its members sent, and deleting an account deletes it, inside the deletion's
 * transaction (`ctx.em`).
 */
export async function exportFeedback(ctx: Ctx, { accountId }: AccountPeople) {
  const rows = await ctx.em.find(FeedbackEntity, { accountId }, { orderBy: { id: 'asc' } });
  const items = rows.map((row) => ({ ...toItem(row), userId: row.userId }));
  return { json: { 'feedback/feedback.json': items } };
}

export async function deleteFeedback(ctx: Ctx, { accountId }: AccountDeletion) {
  await ctx.em.nativeDelete(FeedbackEntity, { accountId });
  return {};
}

export const feedbackPrivacy = [
  onExportAccount.add(exportFeedback),
  onDeleteAccount.add(deleteFeedback),
];
