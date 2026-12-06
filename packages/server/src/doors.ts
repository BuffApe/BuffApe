import type { RouteDef, RouteOutput, RouteRequest } from '@buffcore/contracts';
import {
  auditEntry,
  callerAccountId,
  checkAccess,
  checkCall,
  checkRights,
  failedResult,
  hasRight,
  isAudited,
  markOnce,
  outsideIntake,
  pathAccountId,
  routeAuditObject,
} from './access.ts';
import { withoutActingAccount } from './acting-account.ts';
import { type ActionInput, parseInput } from './action-input.ts';
import { type ActionCall, RULE_STEP, type RuleStep, type Waiting } from './actions.ts';
import { actsAsMachine } from './actor-kinds.ts';
import type { App } from './app.ts';
import { AppError, forbidden, isAppError } from './errors.ts';
import { extensionHandlerOf } from './extension-handler.ts';
import { type FlowScope, FlowStop, flowScope, isFlowStop, withFlow } from './flow-context.ts';
import { flowMemberCheck } from './flow-member-check.ts';
import type { Actor, BoundRoute, Ctx, Subject } from './module.ts';
import { asExtension } from './outbound.ts';
import { entriesOf } from './registry.ts';
import { currentFlowContext, inFlow } from './system-context.ts';

// One action, every door (CONNECT.md): the console, the API, MCP and agents call a route through
// one pipeline: the input checked, access, the action's rule, the handler, the audit. The HTTP
// route checks its input and access before its idempotency replay, then calls `callRoute`; an
// agent's tools and a person's approval call `runAction`, which does it all.

/** A route served by a package that's on, with its key, `<package>.<name>`. */
export interface FoundRoute extends BoundRoute {
  module: string;
  key: string;
}

export type { ActionInput } from './action-input.ts';

/** The sensitive kinds the product lets out through machine doors (none by default). */
export const allowOutOf = (app: App): readonly string[] => app.product.connect?.allowOut ?? [];

/** A route by its key (`<package>.<name>`) or its schema; undefined when no package that's on serves it. */
export function findRoute(app: App, which: string | RouteDef): FoundRoute | undefined {
  const { actions, routes } = app.composition;
  return typeof which === 'string' ? actions.get(which) : routes.get(which);
}

/** The routes an actor may call (an MCP client's tools): those `checkAccess` lets through. */
export function reachableRoutes(app: App, actor: Actor): FoundRoute[] {
  const allowOut = allowOutOf(app);
  return [...app.composition.actions.values()].filter((found) => {
    if (outsideIntake(actor, found.key)) return false;
    try {
      checkAccess(found.route, actor, allowOut);
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * Without the `rules` package (a bare kernel, in its own tests): a person's call runs, and a
 * machine's (through a door, or an added kind not read as people) or an agent's is refused, since
 * nobody could approve it.
 */
const noRules: RuleStep = async (ctx) => {
  if (ctx.flow || actsAsMachine(ctx.app, ctx.actor)) throw new AppError('rule_refused');
  return null;
};

/** The rule step: the `rules` package's answer to `rules.step`, never another package's. */
const ruleStep = (app: App): RuleStep =>
  (entriesOf(app, RULE_STEP).get('rules') as RuleStep | undefined) ?? noRules;

/** Only the parts the route declares (and so validated), as `runAction` reads them. */
const inputOf = (route: RouteDef, request: RouteRequest<RouteDef>): ActionCall['input'] => ({
  params: request.params,
  query: route.query ? request.query : {},
  body: route.body ? request.body : undefined,
});

/**
 * After access: a call to an action meets its rule, which runs it, holds it for a person (the
 * caller gets `{ waiting }`) or refuses it (`rule_refused`); a call a person approved (`ctx.approval`)
 * runs. Then the handler, and the audit naming the key, the door and the credential. `keep` stores
 * the answer before it is audited (the HTTP route's idempotency replay).
 */
export async function callRoute(
  ctx: Ctx,
  found: FoundRoute,
  request: RouteRequest<RouteDef>,
  keep?: (answer: unknown) => Promise<unknown>,
): Promise<unknown> {
  const { route, key } = found;
  // Job and hook authority belongs to the dispatched function. Preserve ordinary route contexts.
  const accountId = pathAccountId(request.params);
  const scoped =
    ctx.job || extensionHandlerOf(ctx) || accountId !== ctx.pathAccountId
      ? { ...ctx, pathAccountId: accountId }
      : ctx;
  const target = asExtension(route.person ? withoutActingAccount(scoped) : scoped, found.module);
  const flow = flowScope(target);
  const check = found.check;
  if (check) await (flow ? inFlow(target, () => check(request, target)) : check(request, target));
  const audit = (detail?: Record<string, unknown>) =>
    ctx.app.hooks.call('server.audit', ctx, auditEntry(key, ctx, request.params, 'ok', detail));
  if (route.action && (ctx.flow || ctx.approval?.action !== key)) {
    const call = { action: key, mark: route.action, input: inputOf(route, request) };
    const held = await ruleStep(ctx.app)(ctx, call);
    if (held) {
      if (ctx.flow) throw new FlowStop(key, 'ask_first');
      const { itemId, displayId } = held.waiting;
      const waiting: Waiting = { waiting: { itemId, displayId } };
      await keep?.(waiting);
      // Whoever asked, a person too: the approval's run is theirs again, naming its approver.
      await audit({ waiting: itemId });
      return waiting;
    }
  }
  if (flow && (!flow.active || !target.em.isInTransaction())) throw forbidden();
  if (flow?.stop) throw flow.stop;
  const result = await (flow
    ? inFlow(target, () => found.handler(request, target))
    : found.handler(request, target));
  await keep?.(result);
  if (ctx.flow || isAudited(route, ctx)) {
    const entry = auditEntry(key, ctx, request.params, 'ok');
    await ctx.app.hooks.call('server.audit', ctx, markOnce(entry, found, ctx, request, result));
  }
  return result;
}

/**
 * The access check as a question (IDENTITY_ACCESS.md): may `ctx.actor` call the action `key`, on
 * `part` when its route acts on a part of an account? The door rules and roles (`checkAccess`),
 * then the right on that part (`checkRights`): what the pipeline checks at every door, for a
 * screen or a service that needs to know first. An action no package that's on serves: no.
 */
export async function can(
  ctx: Ctx,
  key: string,
  part?: Subject,
  scopeAccountId = part?.type === 'account' ? part.id : callerAccountId(ctx),
): Promise<boolean> {
  const found = findRoute(ctx.app, key);
  if (!found || outsideIntake(ctx.actor, key)) return false;
  try {
    checkAccess(found.route, ctx.actor, allowOutOf(ctx.app));
    const accountId =
      ctx.actor?.kind === 'member' && !ctx.actor.via && found.route.part?.type === 'account'
        ? callerAccountId(ctx)
        : undefined;
    await checkRights(
      ctx,
      key,
      found.route,
      part ?? (accountId ? { type: 'account', id: accountId } : undefined),
    );
    if (found.checkScope) {
      if (!scopeAccountId) return false;
      await found.checkScope(ctx, scopeAccountId, part);
    }
    return true;
  } catch (error) {
    if (isAppError(error)) return false;
    throw error;
  }
}

/**
 * Call a route as `ctx.actor`, through the same pipeline as its HTTP route: the input checked
 * against the route's schemas, access (roles; for a machine or an agent, the door rules; the right
 * on the part of an account it acts on), the action's rule, the handler and the audit. By its key (`'content.publish_set'`), or by its schema
 * for a typed answer. An agent's tools call it, and so does a person approving a waiting call (as
 * who asked). A route no package that's on serves throws.
 */
export async function runAction<R extends RouteDef>(
  ctx: Ctx,
  route: R,
  input?: ActionInput,
): Promise<RouteOutput<R> | Waiting>;
export async function runAction(ctx: Ctx, key: string, input?: ActionInput): Promise<unknown>;
export async function runAction(
  ctx: Ctx,
  which: string | RouteDef,
  input: ActionInput = {},
): Promise<unknown> {
  const found = findRoute(ctx.app, which);
  const scope = flowScope(ctx);
  const current = flowScope(currentFlowContext());
  if (current?.actor.kind === 'system' && current !== scope) throw forbidden();
  if (scope) {
    const key = found?.key ?? (typeof which === 'string' ? which : `${which.method} ${which.path}`);
    return runFlowAction(withFlow(ctx, scope), scope, key, found, input);
  }
  if (!found) {
    const named = typeof which === 'string' ? which : `${which.method} ${which.path}`;
    throw new Error(`${named} isn't served by a package that's on`);
  }
  const { route, key } = found;
  if (ctx.pathAccountId) ctx = { ...ctx, pathAccountId: undefined };
  const request = parseInput(route, input, ctx.locale);
  try {
    await checkCall(ctx, key, route, request.params, allowOutOf(ctx.app));
    return await callRoute(ctx, found, request);
  } catch (error) {
    const status = isAppError(error) ? error.status : 500;
    if (status !== 400 && isAudited(route, ctx, failedResult(status))) {
      const entry = auditEntry(key, ctx, request.params, failedResult(status));
      await ctx.app.hooks.call('server.audit', ctx, entry).catch(() => undefined);
    }
    throw error;
  }
}

async function runFlowAction(
  ctx: Ctx,
  scope: FlowScope,
  key: string,
  found: FoundRoute | undefined,
  input: ActionInput,
): Promise<unknown> {
  if (!scope.active || !ctx.em.isInTransaction()) throw forbidden();
  if (scope.stop) throw scope.stop;
  let params: unknown;
  try {
    if (!scope.allowed.has(key)) throw new FlowStop(key, 'action_not_declared');
    if (found?.route.flow !== true || !offersRoute(ctx.app, found)) {
      throw new FlowStop(key, 'action_not_offered');
    }
    const system = scope.actor.kind === 'system';
    const extension = ctx.extension ?? '';
    const caller = ctx.app.composition.byKey.get(extension)?.extension;
    if ((!system || extension) && extension !== found.module && !caller?.uses?.includes(key)) {
      throw new FlowStop(key, 'action_not_declared');
    }
    const { accountId } = scope;
    if (!system) await checkFlowMember(ctx, key, accountId, scope.actor.id);
    const reads = ctx.app.composition.extensions.get(extension)?.reads ?? [];
    if ((!system || extension) && found.route.carries?.some((kind) => !reads.includes(kind))) {
      throw forbidden();
    }
    const request = parseInput(found.route, input, ctx.locale);
    params = request.params;
    for (const value of [request.params, request.query, request.body]) {
      if (namesOtherAccount(value, accountId, system)) throw forbidden();
    }
    await checkCall(ctx, key, found.route, request.params, allowOutOf(ctx.app));
    if (!found.route.action && ruleStep(ctx.app) === noRules) throw new AppError('rule_refused');
    return await callRoute(ctx, found, request);
  } catch (error) {
    if (!scope.active) throw forbidden();
    if (scope.stop) throw scope.stop;
    if (isFlowStop(error)) scope.stop = error;
    else if (isAppError(error) && error.status >= 400 && error.status < 500) {
      scope.stop = new FlowStop(key, error.code === 'ask_first' ? 'ask_first' : 'refused');
    } else {
      scope.failedAction ??= key;
    }
    if (scope.stop) scope.stop.object = routeAuditObject(params, true);
    throw scope.stop ?? error;
  }
}

async function checkFlowMember(ctx: Ctx, key: string, accountId: string, memberId: string) {
  const live = flowMemberCheck.answers(ctx.app).get('identity');
  if (!live || !(await live(ctx, accountId, memberId))) {
    throw new FlowStop(key, 'member_left');
  }
  if (!(await hasRight(ctx, key, { type: 'account', id: accountId }))) {
    throw new FlowStop(key, 'right_lost');
  }
}

/** A reviewed route without a part still belongs to the caller's account. */
function namesOtherAccount(value: unknown, accountId: string, nested: boolean): boolean {
  if (!value || typeof value !== 'object') return false;
  if ('accountId' in value && value.accountId !== undefined && value.accountId !== accountId) {
    return true;
  }
  return nested && Object.values(value).some((child) => namesOtherAccount(child, accountId, true));
}

export const offersRoute = (app: App, found: FoundRoute): boolean =>
  app.composition.byKey.get(found.module)?.extension?.offers?.includes(found.key) ?? false;
