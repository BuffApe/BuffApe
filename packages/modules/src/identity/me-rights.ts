import type { Me } from '@buffcore/contracts/identity';
import {
  type Ctx,
  callerAccountId,
  can,
  isAppError,
  type Subject,
  selectAccount,
} from '@buffcore/server';
import {
  accountOfPart,
  type Holding,
  holdingsOf,
  holdsIn,
  MEMBER_RIGHTS,
  rightActions,
  withHolding,
} from './rights.ts';

type AccountRights = Pick<Me['accounts'][number], 'can' | 'partRights' | 'effectiveCan'>;

function grantedParts(held: Holding) {
  const subjects = new Map<string, Subject>();
  for (const { part } of held.rights) {
    if (part && part.type !== 'account') subjects.set(JSON.stringify([part.type, part.id]), part);
  }
  return [...subjects.values()];
}

/** The original grant listing remains independent of which routes the caller can reach. */
async function grantsOf(ctx: Ctx, held: Holding, actions: string[], subjects: Subject[]) {
  const account = { type: 'account', id: held.account_id };
  const can = actions.filter((key) => holdsIn(ctx.app, held, key, account));
  const extra = actions.filter((key) => !can.includes(key));
  const partRights = [];
  for (const part of subjects) {
    const scoped = extra.filter(
      (key) =>
        (MEMBER_RIGHTS.has(key) ||
          ctx.app.composition.actions.get(key)?.route.part?.type === part.type) &&
        holdsIn(ctx.app, held, key, part),
    );
    if (scoped.length && (await accountOfPart(ctx, part)) === held.account_id) {
      partRights.push({ part, can: scoped });
    }
  }
  return partRights.length ? { can, partRights } : { can };
}

/** Use the same account selection as HTTP, including refusals for roles that cannot switch. */
function actingIn(ctx: Ctx, held: Holding): Ctx | undefined {
  if (callerAccountId(ctx) === held.account_id) return ctx;
  try {
    const actor = selectAccount(ctx.actor, held.account_id);
    if (callerAccountId({ actor }) === held.account_id) return withHolding({ ...ctx, actor }, held);
  } catch (error) {
    if (!isAppError(error)) throw error;
  }
}

async function allowed(ctx: Ctx, acting: Ctx | undefined, accountId: string, part?: Subject) {
  const answers = await Promise.all(
    [...ctx.app.composition.actions.values()].map(async ({ key, route, checkScope }) => {
      if (part && !route.part && !checkScope) return undefined;
      const named = route.part || route.path.split('/').includes(':accountId');
      const target = named ? ctx : acting;
      const subject =
        part ?? (route.part?.type === 'account' ? { type: 'account', id: accountId } : undefined);
      return target && (await can(target, key, subject, accountId)) ? key : undefined;
    }),
  );
  return answers.filter((key) => key !== undefined);
}

/** The grants and the route-access hints for the signed-in person's accounts. */
export async function actionsHeld(ctx: Ctx, userId: string, requested?: Subject) {
  const holdings = await holdingsOf(ctx, userId);
  const actions = rightActions(ctx.app);
  const requestedAccount = requested && (await accountOfPart(ctx, requested));
  const accounts = new Map<string, AccountRights>();
  for (const held of holdings) {
    const scope = withHolding(ctx, held);
    const accountId = held.account_id;
    const subjects = grantedParts(held);
    const grants = await grantsOf(scope, held, actions, subjects);
    const acting = actingIn(scope, held);
    const account = await allowed(scope, acting, accountId);
    const parts = [];
    // A part is named by a grant or by the caller. Its package only needs to resolve its account.
    const named = [{ type: 'account', id: accountId }, ...subjects];
    if (requested && requestedAccount === accountId) {
      if (!named.some(({ type, id }) => type === requested.type && id === requested.id)) {
        named.push(requested);
      }
    }
    for (const part of named) {
      if (part !== requested && (await accountOfPart(scope, part)) !== accountId) continue;
      const can = await allowed(scope, acting, accountId, part);
      if (can.length) parts.push({ part, can });
    }
    accounts.set(accountId, { ...grants, effectiveCan: { account, parts } });
  }
  return accounts;
}
