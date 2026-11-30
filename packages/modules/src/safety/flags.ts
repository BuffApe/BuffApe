import type { FlagDecisionKind, FlagSeverity } from '@buffcore/contracts/inbox';
import { AppError, type Ctx, notFound } from '@buffcore/server';
import { closeItem, findItem, openItem } from '../inbox/index.ts';
import { onFlagDecided } from './points.ts';

/**
 * Safety flags (PRIVACY_SECURITY.md#safety-flags): inbox items of kind `flag` with a severity,
 * which this package adds to the inbox. Product code raises them; a person decides each one,
 * resolved or not a concern, with a note; the product hears the decision (`onFlagDecided`).
 */

export const FLAG = 'flag';

export const flagDecided = new AppError({
  code: 'flag_decided',
  status: 409,
  messageKey: 'safety.errors.flagDecided',
});

export interface RaiseFlagInput {
  /** The product's flag type, e.g. `distress`. Kept as the item's `detail.type`. */
  type: string;
  severity: FlagSeverity;
  /** What Safety's list shows. Never name a person: the list may be offered to machines. */
  subject: string;
  /** The moment it is about, as `<type>:<id>`, e.g. `session:<id>`. */
  ref: string;
  accountId?: string;
  /** The profile it is about, if any. */
  profileId?: string;
  /** What the product's panel needs: IDs, scores, the rule that matched. Never a person's words. */
  detail?: Record<string, unknown>;
}

/**
 * Raise a flag: an open item in Safety. Pass the context of your own transaction
 * (`{ ...ctx, em }`), so the flag commits, or rolls back, with the work that found it. A flag at
 * or above the product's `pageAt` pages every active Owner once it commits (`paging.ts`).
 */
export async function raiseFlag(
  ctx: Ctx,
  input: RaiseFlagInput,
): Promise<{ id: string; displayId: string }> {
  const { type, detail, accountId, profileId, ...item } = input;
  return openItem(ctx, {
    kind: FLAG,
    ...item,
    detail: { ...detail, type },
    ...(accountId ? { accountId } : {}),
    ...(profileId ? { profileId } : {}),
  });
}

/**
 * Close an open flag with a person's decision and note, then tell the product (`onFlagDecided`)
 * in the same transaction, so a failing answer leaves the flag open. When two people decide at
 * once, one decision lands and the other hears the flag was decided.
 */
export async function decideFlag(
  ctx: Ctx,
  itemId: string,
  input: { decision: FlagDecisionKind; note: string },
): Promise<void> {
  await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const close = { resolution: input.decision, note: input.note, kind: FLAG };
    const closed = await closeItem(tx, itemId, close);
    const flag = await findItem(tx, itemId, FLAG);
    if (!flag) throw notFound();
    if (!closed) throw flagDecided;
    await onFlagDecided.call(ctx.app, tx, {
      itemId: flag.id,
      type: String(flag.detail.type ?? ''),
      // raiseFlag always sets one.
      severity: flag.severity as FlagSeverity,
      decision: input.decision,
      ref: flag.ref,
      accountId: flag.accountId ?? null,
      profileId: flag.profileId ?? null,
    });
  });
}
