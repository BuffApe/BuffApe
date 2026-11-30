import { type Actor, AppError, type Ctx, hookPoint, isAddedKind } from '@buffcore/server';
import { accountMembers, activeOperators, findPeople } from '../identity/index.ts';

/**
 * BC-D23: an approved call runs as who asked, so approving first checks they are still there: an
 * API key not revoked or expired, an operator (in the console or through an MCP client) still
 * active, a member's sign-in not deleted, a kind a package adds still let in by its package. An
 * agent has nothing here to lose. A person also still holds an account role in every account the
 * call carried (`accountIds`), since it runs with them: one who left, or now holds single rights
 * only there, is gone.
 */

/** Whether the package behind a machine door or an added kind still lets this requester in; undefined when not theirs. */
type Live = (ctx: Ctx, actor: Actor) => Promise<boolean | undefined>;

/**
 * Answered by `connect` for API keys and machines, and by `devices` for its kinds: a requester
 * nobody vouches for is gone.
 */
export const requesterLive = hookPoint<Live>('rules.requesterLive', 'all');

const REQUESTER_GONE = {
  code: 'requester_gone',
  status: 409,
  messageKey: 'rules.errors.requesterGone',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function stillThere(ctx: Ctx, actor: Actor): Promise<boolean> {
  if (actor.via === 'api-key' || isAddedKind(actor)) {
    return (await requesterLive.call(ctx.app, ctx, actor)).includes(true);
  }
  if (actor.kind !== 'operator' && actor.kind !== 'member') return true;
  if (!UUID.test(actor.id)) return false;
  const there =
    actor.kind === 'operator'
      ? (await activeOperators(ctx.em, { userIds: [actor.id] })).length > 0
      : (await findPeople(ctx.em, [actor.id])).length > 0;
  return there && (await stillIn(ctx, actor));
}

/** Whether the person still holds an account role in every account the call carried. */
async function stillIn(ctx: Ctx, actor: Actor): Promise<boolean> {
  for (const accountId of actor.accountIds ?? []) {
    const members = await accountMembers(ctx.em, accountId);
    if (!members.some((m) => m.userId === actor.id)) return false;
  }
  return true;
}

/** Refuse (`requester_gone`) when who asked is no longer there; the call stays open to decline. */
export async function checkRequester(ctx: Ctx, actor: Actor): Promise<void> {
  if (!(await stillThere(ctx, actor))) throw new AppError(REQUESTER_GONE);
}
