import { callerAccountId } from './access.ts';
import { flowScope } from './flow-context.ts';
import type { Ctx } from './module.ts';
import { asExtension } from './outbound.ts';

// Like job ownership, this belongs to the dispatched context. A spread into a route drops it.
// Installed extensions can read it even when they resolve their own copy of @buffcore/server.
const HANDLER = Symbol.for('buffcore.extensionHandler');
interface HandlerScope {
  readonly key: string;
  readonly accountId: string | undefined;
  readonly em: Ctx['em'];
}
// The account a job queued here carries. Unlike the scope (which a copy must not inherit, so no
// copy can store as the handler), this one is enumerable: an ordinary copy of the context (a
// spread, a replaced `em`, a changed actor) keeps it, so a job is bound however the context was
// copied. It only restricts: it names the account the handler was bound to.
const CARRY = Symbol.for('buffcore.extensionHandlerAccount');
type HandlerCtx = Ctx & { [HANDLER]?: HandlerScope; [CARRY]?: { readonly accountId?: string } };

/** The extension and account trusted for this server handler, while it runs in its transaction. */
export function extensionHandlerOf(ctx: Ctx): Pick<HandlerScope, 'key' | 'accountId'> | undefined {
  const scope = (ctx as HandlerCtx)[HANDLER];
  if (scope?.em === ctx.em && ctx.em.isInTransaction()) return scope;
}

/**
 * The account a job queued from this context carries (jobs.ts). Inside an extension handler it is
 * the account the handler was bound to, however its context was copied; never `ctx.accountId`,
 * which a handler can set. A context that names an extension (`ctx.extension`) but lost the
 * binding (an extension's route, or a context rebuilt by hand) carries the account the context
 * itself gives, as the handler would have been bound to, rather than none. A context that was
 * never an extension's carries none, as when no account was bound.
 */
export function boundAccountOf(ctx: Ctx): string | null {
  const flow = flowScope(ctx);
  if (flow?.actor.kind === 'system') return flow.accountId;
  const carry = (ctx as HandlerCtx)[CARRY];
  if (carry) return carry.accountId ?? null;
  if (!ctx.extension) return null;
  return ctx.accountId ?? ctx.pathAccountId ?? ctx.actor?.accountId ?? callerAccountId(ctx) ?? null;
}

/**
 * Run an extension's handler or job as that extension. A job's `carried` account (the one its
 * enqueuing handler was bound to) comes before any account derived from the context.
 */
export async function withExtensionHandler<T>(
  ctx: Ctx,
  key: string,
  run: (ctx: Ctx) => Promise<T>,
  carried?: string | null,
) {
  const owned = asExtension(ctx, key);
  if (owned === ctx) return run(ctx);
  const accountId =
    carried ?? ctx.accountId ?? ctx.pathAccountId ?? ctx.actor?.accountId ?? callerAccountId(ctx);
  const scope: HandlerScope = Object.freeze({ key, accountId, em: ctx.em });
  Object.defineProperty(owned, HANDLER, { configurable: true, value: scope });
  Object.defineProperty(owned, CARRY, {
    configurable: true,
    enumerable: true,
    value: Object.freeze({ accountId }),
  });
  try {
    return await run(owned);
  } finally {
    Reflect.deleteProperty(owned, HANDLER);
    Reflect.deleteProperty(owned, CARRY);
  }
}
