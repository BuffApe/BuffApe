import {
  adminAskDeletion,
  adminAskExport,
  adminCancelPrivacyRequest,
  adminListPrivacyRequests,
  askDeletion,
  askExport,
  cancelPrivacyRequest,
  getPrivacySettings,
  listPrivacyRequests,
} from '@buffcore/contracts/privacy';
import { handle, notFound } from '@buffcore/server';
import {
  isMemberOf,
  requireAccountOwner,
  requireMemberOf,
  requirePerson,
  requireRecentSignIn,
} from './access.ts';
import { subjectOfBody } from './adapter.ts';
import { privacySettings } from './config.ts';
import * as requests from './requests.ts';

/**
 * Two doors to the same actions: the app (asking needs a recent sign-in), and People (`roles`,
 * audited by the server). Only the app's whole-account requests require account membership as Owner.
 */
export const routes = [
  handle(getPrivacySettings, async (_input, ctx) => {
    const { holdDays, retention } = privacySettings(ctx.app);
    return { holdDays, exportDays: retention.exports };
  }),
  handle(askExport, async ({ params }, ctx) => {
    requireMemberOf(ctx, params.accountId);
    await requireAccountOwner(ctx, params.accountId);
    requireRecentSignIn(ctx);
    return requests.askExport(ctx, params.accountId);
  }),
  handle(askDeletion, async ({ params, body }, ctx) => {
    requireMemberOf(ctx, params.accountId);
    const subject = subjectOfBody(body);
    if (!subject) await requireAccountOwner(ctx, params.accountId);
    requireRecentSignIn(ctx);
    return requests.askDeletion(ctx, params.accountId, subject);
  }),
  handle(listPrivacyRequests, ({ params, query }, ctx) => {
    requireMemberOf(ctx, params.accountId);
    return requests.listRequests(ctx, params.accountId, query);
  }),
  handle(cancelPrivacyRequest, async ({ params }, ctx) => {
    const person = requirePerson(ctx.actor);
    const row = await requests.getRequest(ctx, params.requestId);
    if (!isMemberOf(person, row.accountId)) throw notFound();
    return requests.cancelDeletion(ctx, row.id);
  }),
  handle(adminAskExport, ({ params }, ctx) => requests.askExport(ctx, params.accountId)),
  handle(adminAskDeletion, ({ params, body }, ctx) =>
    requests.askDeletion(ctx, params.accountId, subjectOfBody(body)),
  ),
  handle(adminListPrivacyRequests, ({ params, query }, ctx) =>
    requests.listRequests(ctx, params.accountId, query),
  ),
  handle(adminCancelPrivacyRequest, async ({ params }, ctx) => {
    const row = await requests.getRequest(ctx, params.requestId);
    return requests.cancelDeletion(ctx, row.id);
  }),
];
