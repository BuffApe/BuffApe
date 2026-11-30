import type { App } from './app.ts';
import { forbidden } from './errors.ts';
import type { Actor, AuditEntry, Ctx } from './module.ts';
import { currentFlowContext } from './system-context.ts';

export const FLOW_STOP_REASONS = [
  'member_left',
  'right_lost',
  'action_not_declared',
  'action_not_offered',
  'ask_first',
  'refused',
] as const;
export type FlowStopReason = (typeof FLOW_STOP_REASONS)[number];

export interface FlowScope {
  accountId: string;
  actor: Actor;
  reference: NonNullable<Ctx['flow']>;
  allowed: ReadonlySet<string>;
  active: boolean;
  stop?: FlowStop;
  failedAction?: string;
}

// The marker follows copies of the context used by nested dispatch and transaction helpers.
const SCOPE = Symbol.for('buffcore.flowScope');
type FlowCtx = Ctx & { [SCOPE]?: FlowScope };

export function flowScope(ctx: Ctx | undefined): FlowScope | undefined {
  return (ctx as FlowCtx | undefined)?.[SCOPE];
}

/** Service boundaries use their own action key, even when reached inside an offered route. */
export function requireSystemFlowAccount(
  app: App,
  key: string,
  ctx = currentFlowContext(),
): string | undefined {
  const active = flowScope(currentFlowContext());
  const scope = flowScope(ctx);
  if (scope?.actor.kind !== 'system' && active?.actor.kind !== 'system') return undefined;
  const accountId = ctx && systemFlowAccount(ctx, key);
  if (!accountId || ctx?.app !== app || (active && active !== scope)) {
    throw forbidden({ right: key });
  }
  return accountId;
}

/** The account that gives this system flow a right to the named action during its step. */
export function systemFlowAccount(ctx: Ctx, key: string): string | undefined {
  const scope = flowScope(ctx);
  if (
    scope?.active &&
    scope.actor.kind === 'system' &&
    scope.actor === ctx.actor &&
    scope.allowed.has(key) &&
    ctx.em.isInTransaction()
  ) {
    return scope.accountId;
  }
}

export function withFlow(ctx: Ctx, scope: FlowScope): Ctx {
  const { approval: _approval, ...base } = ctx;
  const bound: FlowCtx = {
    ...base,
    actor: scope.actor,
    flow: scope.reference,
    ...(scope.actor.kind === 'system'
      ? { accountId: scope.accountId, pathAccountId: undefined }
      : {}),
    [SCOPE]: scope,
  };
  return bound;
}

const STOP = Symbol.for('buffcore.flowStop');
export class FlowStop extends Error {
  readonly [STOP] = true;
  readonly action: string;
  readonly reason: FlowStopReason;
  object?: Pick<AuditEntry, 'objectType' | 'objectId'>;

  constructor(action: string, reason: FlowStopReason) {
    super(reason);
    this.action = action;
    this.reason = reason;
  }
}

export const isFlowStop = (error: unknown): error is FlowStop =>
  error instanceof Error && (error as FlowStop)[STOP] === true;

export async function auditFlowCall(
  ctx: Ctx,
  action: string,
  result: 'denied' | 'error',
  fields?: Pick<AuditEntry, 'flowStop' | 'objectType' | 'objectId'>,
) {
  await ctx.app.hooks.call('server.audit', ctx, {
    action,
    result,
    via: `flow:${ctx.flow?.flowId}`,
    ...fields,
  });
}
