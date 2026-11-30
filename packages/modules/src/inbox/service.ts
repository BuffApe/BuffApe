import type { FlagSeverity, InboxPriority } from '@buffcore/contracts/inbox';
import { APPROVAL } from '@buffcore/contracts/rules';
import { AppError, type Ctx } from '@buffcore/server';
import { activeOperators } from '../identity/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { InboxItem } from './entities.ts';
import { inboxKinds } from './kinds.ts';

export const assigneeInvalid = new AppError({
  code: 'assignee_invalid',
  status: 400,
  messageKey: 'inbox.errors.assigneeInvalid',
});

export interface OpenItemInput {
  /** What sort of item this is, e.g. `set_review`. */
  kind: string;
  subject: string;
  /** What it is about, as `<type>:<id>`, e.g. `content_set:<id>`. Resolve it later with the same ref. */
  ref: string;
  /** What the owning module's screen needs to show the item. IDs and short text, no secrets. */
  detail?: Record<string, unknown>;
  accountId?: string;
  /** The profile it is about, if any: kept until the inbox screens' prototype, which shows it. */
  profileId?: string;
  priority?: InboxPriority;
  /** How grave it is: Safety's order (`listBySeverity`) lists the gravest first. */
  severity?: FlagSeverity;
}

/**
 * Put something in the inbox. It joins the caller's transaction when `ctx.em` is one, and its
 * kind's `opened` is told in it (`inboxKinds`). Returns the item's ID and its short display ID.
 */
export async function openItem(
  ctx: Ctx,
  input: OpenItemInput,
): Promise<{ id: string; displayId: string }> {
  const item = ctx.em.create(InboxItem, {
    displayId: await newDisplayId(ctx.em, InboxItem, 'IN'),
    kind: input.kind,
    subject: input.subject,
    ref: input.ref,
    detail: input.detail ?? {},
    ...(input.accountId ? { accountId: input.accountId } : {}),
    ...(input.profileId ? { profileId: input.profileId } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.severity ? { severity: input.severity } : {}),
  });
  await ctx.em.flush();
  const opened = { id: item.id, displayId: item.displayId, severity: input.severity ?? null };
  await inboxKinds.entries(ctx.app).get(input.kind)?.opened?.(ctx, opened);
  return { id: item.id, displayId: item.displayId };
}

/**
 * Close every open item about `ref`, with how it ended (e.g. `approved`, `sent_back`).
 * Called by the owning module's action; there is no generic resolve route. Returns how many closed.
 */
export async function resolveByRef(
  ctx: Pick<Ctx, 'em' | 'actor'>,
  ref: string,
  resolution: string,
): Promise<number> {
  return ctx.em.nativeUpdate(
    InboxItem,
    { ref, status: 'open' },
    {
      status: 'resolved',
      resolvedAt: new Date(),
      resolvedBy: ctx.actor?.id ?? 'system',
      resolution,
    },
  );
}

/**
 * When an item closes, the calls still waiting about it (`item:<id>`, e.g. an agent's reply to a
 * report) close as rejected: a person decided, so none of them may run any more.
 */
export async function closeDraftsAbout(ctx: Ctx, itemId: string): Promise<number> {
  return ctx.em.nativeUpdate(
    InboxItem,
    { kind: APPROVAL, ref: `item:${itemId}`, status: 'open' },
    {
      status: 'resolved',
      resolvedAt: new Date(),
      resolvedBy: ctx.actor?.id ?? 'system',
      resolution: 'rejected',
    },
  );
}

/** Assign an item to an active operator, or to nobody (`null`). */
export async function assignItem(
  ctx: Ctx,
  itemId: string,
  assigneeId: string | null,
): Promise<void> {
  if (assigneeId && !(await activeOperators(ctx.em, { userIds: [assigneeId] })).length) {
    throw assigneeInvalid;
  }
  const updated = await ctx.em.nativeUpdate(InboxItem, { id: itemId }, { assigneeId });
  if (!updated) throw new AppError('not_found');
}
