import { DraftRule } from '@buffcore/contracts/automation';
import { type NoDraftReason, REPLY_TEXT_MAX } from '@buffcore/contracts/inbox';
import type { EntityManager } from '@buffcore/db';
import { type App, type Ctx, enqueue, isAppError } from '@buffcore/server';
import { z } from 'zod';
import { AiInputRejected, aiConfig, run } from '../ai/index.ts';
import { updateDetail } from '../inbox/index.ts';
import { proposeAction } from './action-tools.ts';
import { automationConfig } from './config.ts';
import { playbook } from './playbooks.ts';

/** Both reply purposes use the same class setting and output. */
export const Reply = z.object({
  reply: z.string().trim().min(1).max(REPLY_TEXT_MAX).nullable(),
  rule: DraftRule.nullable(),
});
export type Reply = z.infer<typeof Reply>;

export const replyInput = (itemId: string, text?: string) => ({
  params: { itemId },
  query: {},
  body: text === undefined ? undefined : { text },
});

export function receivesReplies(app: App, holds: readonly string[]): boolean {
  const cls = automationConfig(app).classes['support.draft_reply'];
  const receives = aiConfig(app).classes[cls]?.receives ?? [];
  return holds.every((kind) => receives.includes(kind));
}

/** The intake and job share a transaction lock, so the job waits for the message to commit. */
export const lockDraft = (em: EntityManager, itemId: string) =>
  em.execute('select pg_advisory_xact_lock(hashtext(?))', [`automation_draft:${itemId}`]);

export const drafting = (ctx: Pick<Ctx, 'em'>, itemId: string, on: boolean) =>
  updateDetail(ctx, itemId, { drafting: on ? true : null });

/** Queue IDs only, as the system in the product's language. */
export async function queueDraft(ctx: Ctx, itemId: string, job: string): Promise<void> {
  await lockDraft(ctx.em, itemId);
  await drafting(ctx, itemId, true);
  const locale = ctx.app.product.locales[0] ?? 'en';
  await enqueue(
    { ...ctx, actor: { kind: 'system', id: 'system' }, locale },
    job,
    { itemId },
    { key: itemId },
  );
}

/** Read the support playbook once; missing is fine, other failures still fail the job. */
async function supportBody(ctx: Ctx): Promise<string | null> {
  try {
    return (await playbook(ctx, 'support')).body;
  } catch (error) {
    if (isAppError(error) && error.code === 'not_found') return null;
    throw error;
  }
}

/** A refused input never reaches a model; an unavailable model leaves the reply to a person. */
export async function writeReply(
  ctx: Ctx,
  purpose: string,
  input: Record<string, unknown>,
  options: { locale?: string; personId?: string } = {},
): Promise<Reply | null> {
  const playbook = await supportBody(ctx);
  try {
    const { output } = await run<Reply | null>(ctx, {
      purpose,
      input: { ...input, playbook },
      ...options,
    });
    return output?.reply ? output : null;
  } catch (error) {
    if (!(error instanceof AiInputRejected)) throw error;
    ctx.log.warn({ purpose }, 'no draft: the AI input check refused the input');
    return null;
  }
}

/** Propose through the action's usual rule; the dial may have gone off while AI was writing. */
export async function proposeReply(
  ctx: Ctx,
  purpose: string,
  action: string,
  itemId: string,
  reply: Reply,
): Promise<NoDraftReason | null> {
  if (!reply.reply) return 'declined';
  try {
    await proposeAction(ctx, {
      purpose,
      action,
      input: replyInput(itemId, reply.reply),
      ...(reply.rule ? { rule: reply.rule } : {}),
    });
    return null;
  } catch (error) {
    if (isAppError(error) && error.code === 'rule_refused') return 'off';
    throw error;
  }
}
