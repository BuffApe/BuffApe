import { isDeepStrictEqual } from 'node:util';
import { type ActionRule, APPROVAL, decisionNoteSchema } from '@buffcore/contracts/rules';
import {
  type ActionCall,
  type Actor,
  type ActorKindDef,
  AppError,
  type ApprovalRun,
  addedKindOf,
  type Ctx,
  callerAccountId,
  findRoute,
  forbidden,
  has,
  notFound,
  runAction,
  throughDoor,
} from '@buffcore/server';
import { z } from 'zod';
import { closeItem, findItem, type InboxItemRow, openItem, reopenItem } from '../inbox/index.ts';
import { OWNERS } from './decide.ts';
import { checkRequester } from './requester.ts';
import { actionTitle } from './store.ts';

/**
 * Approvals (AUTOMATION.md): a call its rule holds waits for a person as an inbox item, opened
 * through the inbox's own service, where Automation › Approvals lists it; with no such screen it
 * is refused. A person decides it only in the console: approving checks who asked is still there
 * (BC-D23), then runs the action once, through `runAction`, as them (their actor as they asked,
 * the audit row naming the approver beside them); rejecting closes it. The item closes before the action runs, so two people can't both run it; if the
 * action fails, it opens again and the error is the approver's.
 */

/**
 * The package whose screen lists waiting calls: Automation › Approvals. A call waits only when it
 * is composed; otherwise no one could approve it (BC-D23).
 */
export const APPROVALS_SCREEN = 'automation';

/**
 * The reserved approver: who asked. A member's own AI client or key that waits by default waits
 * for that member (the user door): an item of its own kind, `OWN_ASK`, which the console's
 * Approvals doesn't list, answered in the app (`own-asks.ts`).
 */
export const REQUESTER = 'requester';
export const OWN_ASK = 'own_ask';

/** Whether a held call waits for who asked: a member through a door, its approver `requester`. */
export const isOwnAsk = (actor: Actor | null, approvers: readonly string[] = OWNERS) =>
  actor?.kind === 'member' && throughDoor(actor) && approvers.includes(REQUESTER);

/** Who asked, by IDs: a person, an API key, an MCP client acting for its operator, an agent's purpose. */
export type Caller = Pick<Actor, 'kind' | 'id' | 'via' | 'credentialId'>;

/** What a waiting call's inbox item holds in `detail`. Other packages may add to it (a cited rule). */
export interface ApprovalDetail {
  /** `<package>.<name>`. */
  action: string;
  /** What the caller sent, as the action's route checked it. */
  input: ActionCall['input'];
  caller: Caller;
  /**
   * Who asked, as they asked (IDs, roles, the door): approved, the call runs as them. A call held
   * before BC-D23 has none, and runs as its approver, as it would have then.
   */
  actor?: Actor;
  /** The roles that may approve it; an Owner always may. */
  approvers?: readonly string[];
  /** The approver may change its body first (a draft). */
  edit?: boolean;
  /** The rule that held it, for Approvals to say why it waits; calls held before E5 have none. */
  heldBy?: ActionRule;
  /** v0.6's waiting calls said this instead of `edit` and `approvers`. */
  dial?: 'draft' | 'ask_first';
  /** The body a person ran instead, when they edited it. */
  edited?: unknown;
  [key: string]: unknown;
}

/** What `requestApproval` is asked to hold. */
export interface ApprovalRequest {
  action: string;
  input: ActionCall['input'];
  /** The roles that may approve it; an Owner always may. Default: the Owners. */
  approvers?: readonly string[];
  /** The approver may change its body before it runs. */
  edit?: boolean;
  /** The rule that held it. */
  rule?: ActionRule;
}

export const APPROVAL_CLOSED = {
  code: 'approval_closed',
  status: 409,
  messageKey: 'rules.errors.approvalClosed',
};
const NOT_EDITABLE = {
  code: 'approval_not_editable',
  status: 400,
  messageKey: 'rules.errors.notEditable',
};
export const ACTION_UNAVAILABLE = {
  code: 'action_unavailable',
  status: 409,
  messageKey: 'rules.errors.actionUnavailable',
};
/** A call that would wait, with no screen where anyone could approve it. */
const NO_APPROVER = { code: 'rule_refused', status: 403, messageKey: 'rules.errors.noApprover' };

const callerOf = (actor: Actor): Caller => ({
  kind: actor.kind,
  id: actor.id,
  ...(actor.via ? { via: actor.via } : {}),
  ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
});

/**
 * What the call is about, as the audit names a route's object: its first path parameter
 * (`reportId` → `report:<id>`), else the action (`action:<package>.<name>`). Closing every item
 * about a thing closes the calls waiting about it too.
 */
function refOf(action: string, params: Record<string, unknown>): string {
  const [key, value] = Object.entries(params)[0] ?? [];
  return key ? `${key.replace(/Id$/, '')}:${String(value)}` : `action:${action}`;
}

const isId = (value: unknown): value is string => z.uuid().safeParse(value).success;

/**
 * The account or profile its input names, else the account of who asked (a member's, or the one
 * an added kind acts for) and, when who asked is a profile (an added kind whose `subject` is one),
 * that profile, so deleting that person deletes the waiting call (it would run as them). Any other
 * added kind's call, a machine's, goes with its account only.
 */
function aboutOf(params: Record<string, unknown>, actor: Actor, kind?: ActorKindDef) {
  const accountId = isId(params.accountId) ? params.accountId : callerAccountId({ actor });
  const own = kind?.subject === 'profile' && isId(actor.id) ? actor.id : undefined;
  const profileId = isId(params.profileId) ? params.profileId : own;
  return { ...(accountId ? { accountId } : {}), ...(profileId ? { profileId } : {}) };
}

/**
 * Hold a call for a person: an inbox item the console lists, whose subject is the action's title.
 * The caller is `ctx.actor`, kept as they asked. A call nobody signed in to make can't wait, nor
 * one no screen would show (`rule_refused`, saying no one can approve it yet). A member's own ask
 * (`isOwnAsk`) waits for them in the app, whatever the console has.
 */
export async function requestApproval(
  ctx: Ctx,
  request: ApprovalRequest,
): Promise<{ itemId: string; displayId: string }> {
  if (!ctx.actor || ctx.flow) throw new AppError('rule_refused');
  const own = isOwnAsk(ctx.actor, request.approvers);
  if (!own && !has(ctx.app, APPROVALS_SCREEN)) throw new AppError(NO_APPROVER);
  const params = (request.input.params ?? {}) as Record<string, unknown>;
  const detail: ApprovalDetail = {
    action: request.action,
    input: request.input,
    caller: callerOf(ctx.actor),
    actor: ctx.actor,
    approvers: [...(request.approvers ?? OWNERS)],
    edit: request.edit ?? false,
    ...(request.rule ? { heldBy: request.rule } : {}),
    // Who answers an own ask, for the app to find it by.
    ...(own ? { askedBy: [ctx.actor.id] } : {}),
  };
  const { id, displayId } = await openItem(ctx, {
    kind: own ? OWN_ASK : APPROVAL,
    // Stored in the asker's real language, never a pseudo-locale; readers get it in theirs.
    subject: actionTitle(ctx.app.i18n.forLocale(ctx.locale), request.action),
    ref: refOf(request.action, params),
    detail,
    ...aboutOf(params, ctx.actor, addedKindOf(ctx.app, ctx.actor)),
  });
  return { itemId: id, displayId };
}

/** A waiting call's detail, as v0.6's rows said it too. */
export function approvalOf(item: InboxItemRow): ApprovalDetail & { edit: boolean } {
  const detail = item.detail as ApprovalDetail;
  return {
    ...detail,
    approvers: detail.approvers ?? OWNERS,
    edit: detail.edit ?? detail.dial === 'draft',
  };
}

/** A waiting call's item, open or not; `not_found` when there is none. */
export async function approvalItem(ctx: Ctx, itemId: string): Promise<InboxItemRow> {
  const item = await findItem(ctx, itemId, APPROVAL);
  if (!item) throw notFound();
  return item;
}

/**
 * The roles whose waiting calls this person decides, or null for an Owner, who decides every one
 * (Approvals lists those). Only a person in the console decides: an operator signed in with two steps.
 */
export function decidesFor(actor: Actor | null): readonly string[] | null {
  if (actor?.kind !== 'operator' || throughDoor(actor) || actor.preview) throw forbidden();
  if (actor.needsTwoFactor) throw new AppError('two_factor_required');
  const roles = actor.roles ?? [];
  return roles.includes('owner') ? null : roles;
}

/** Refused unless the person decides calls for one of these approver roles (an Owner always does). */
export function checkApprover(
  actor: Actor | null,
  approvers: readonly string[],
): asserts actor is Actor {
  const roles = decidesFor(actor);
  if (roles && !approvers.some((role) => roles.includes(role))) {
    throw forbidden({ needs: approvers });
  }
}

/** The open call and who decides it, an approver in the console; refused otherwise. */
async function waiting(ctx: Ctx, itemId: string) {
  const item = await approvalItem(ctx, itemId);
  const detail = approvalOf(item);
  const { actor } = ctx;
  checkApprover(actor, detail.approvers ?? OWNERS);
  if (item.status !== 'open') throw new AppError(APPROVAL_CLOSED);
  return { item, detail, approver: actor };
}

/**
 * Approve a waiting call as the person (`ctx`, the approver): its action runs once through
 * `runAction`, as who asked, and its audit row names the approver beside them. `body` replaces
 * the action's body where its rule lets the approver edit; a body that differs makes it `edited`.
 */
export async function approve(
  ctx: Ctx,
  itemId: string,
  edit: { body?: unknown; decisionNote?: string } = {},
): Promise<{ resolution: 'approved' | 'edited' }> {
  const { item, detail, approver } = await waiting(ctx, itemId);
  const note = decisionNoteSchema.safeParse(edit.decisionNote);
  if (!note.success) throw new AppError('validation_failed');
  const found = findRoute(ctx.app, detail.action);
  if (!found) throw new AppError(ACTION_UNAVAILABLE, { action: detail.action });
  if (detail.actor) await checkRequester(ctx, detail.actor);
  const editing = edit.body !== undefined;
  if (editing && (!detail.edit || !found.route.body)) throw new AppError(NOT_EDITABLE);
  const edited = editing && !isDeepStrictEqual(edit.body, detail.input.body);
  const resolution = edited ? 'edited' : 'approved';
  const closed = await closeItem(ctx, item.id, {
    resolution,
    note: note.data,
    detail: edited ? { ...item.detail, edited: edit.body } : item.detail,
  });
  if (!closed) throw new AppError(APPROVAL_CLOSED);
  const approval: ApprovalRun = { itemId: item.id, action: found.key, approvedBy: approver.id };
  try {
    const input = edited ? { ...detail.input, body: edit.body } : detail.input;
    await runAction({ ...ctx, actor: detail.actor ?? approver, approval }, found.key, input);
  } catch (error) {
    await reopenItem(ctx, item.id, item.detail, { decisionNote: item.decisionNote });
    throw error;
  }
  return { resolution };
}

/** Close a waiting call without running it. */
export async function reject(
  ctx: Ctx,
  itemId: string,
  decision: { decisionNote?: string } = {},
): Promise<ApprovalDetail> {
  const { item, detail } = await waiting(ctx, itemId);
  const note = decisionNoteSchema.safeParse(decision.decisionNote);
  if (!note.success) throw new AppError('validation_failed');
  if (!(await closeItem(ctx, item.id, { resolution: 'rejected', note: note.data }))) {
    throw new AppError(APPROVAL_CLOSED);
  }
  return detail;
}
