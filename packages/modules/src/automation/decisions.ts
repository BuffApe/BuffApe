import { approveDraft, rejectDraft } from '@buffcore/contracts/automation';
import { type Ctx, handle } from '@buffcore/server';
import { approve, reject } from '../rules/index.ts';
import { noDraft, REPLY_ACTION } from './draft-reply.ts';

/**
 * A person ends an AI draft in the console, as Automation › AI drafts asks: the `rules` package's
 * approvals decide it (approving runs its action once, as who asked; rejecting closes it). A rejected
 * reply also leaves its report saying so.
 */

/** Reject a waiting draft; a rejected reply leaves its report saying why no draft waits. */
export async function rejectDraftCall(
  ctx: Ctx,
  itemId: string,
  decision: { decisionNote?: string } = {},
): Promise<{ resolution: 'rejected' }> {
  const { action, input } = await reject(ctx, itemId, decision);
  const report = (input.params as { itemId?: unknown } | undefined)?.itemId;
  if (action === REPLY_ACTION && typeof report === 'string') {
    await noDraft(ctx, report, 'rejected');
  }
  return { resolution: 'rejected' };
}

export const decisionRoutes = [
  handle(approveDraft, ({ params, body }, ctx) => approve(ctx, params.itemId, body)),
  handle(rejectDraft, ({ params, body }, ctx) => rejectDraftCall(ctx, params.itemId, body)),
];
