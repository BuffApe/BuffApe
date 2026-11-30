import { zId } from '@buffcore/contracts';
import { callerAccountId, throughDoor } from './access.ts';
import { isAddedKind } from './actor-kinds.ts';
import { forbidden } from './errors.ts';
import type { Actor, Ctx } from './module.ts';

export const namesPathAccount = (params: unknown) => Object.hasOwn(params ?? {}, 'accountId');

/** Resolve a member's choice from their authenticated memberships, without a lookup. */
export function selectAccount(actor: Actor | null, header: string | string[] | undefined) {
  if (header === undefined || isAddedKind(actor) || throughDoor(actor)) return actor;
  if (actor?.kind !== 'member' || actor.preview || typeof header !== 'string') throw forbidden();
  const accountId = header.toLowerCase();
  if (!zId.safeParse(accountId).success || !actor.accountIds?.includes(accountId))
    throw forbidden();
  // Copy the actor for this request and preserve private authentication metadata.
  return Object.defineProperties(
    {},
    {
      ...Object.getOwnPropertyDescriptors(actor),
      actingAccountId: { value: accountId, enumerable: true },
    },
  ) as Actor;
}

/** A person route receives the caller and their memberships, without an acting account. */
export function withoutActingAccount(ctx: Ctx): Ctx {
  if (ctx.actor?.actingAccountId === undefined) return ctx;
  const { actingAccountId: _selection, ...claims } = Object.getOwnPropertyDescriptors(ctx.actor);
  return { ...ctx, actor: Object.defineProperties({}, claims) as Actor };
}

/** A member's writes are replayed by account, unless the URL already names the account. */
export function replayCaller(actor: Actor | null, ip: string, params: unknown): string {
  const caller = actor?.id ?? ip;
  if (actor?.kind !== 'member' || namesPathAccount(params)) return caller;
  const accountId = callerAccountId({ actor });
  return accountId ? `${caller}:${accountId}` : caller;
}
