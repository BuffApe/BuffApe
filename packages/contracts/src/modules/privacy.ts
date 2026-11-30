// Privacy (core, PRIVACY_SECURITY.md): the app's whole-account requests require its account Owner.
// One action behind each pair of routes: the app's door (`/v1/accounts/…`, a recent sign-in to
// ask) and the console's (`/v1/admin/…`, audited). Members may still delete one profile.
import { z } from 'zod';
import { cursorQuery, page, zId } from '../common.ts';
import { route } from '../route.ts';

export const PRIVACY_REQUEST_TYPES = ['export', 'deletion'] as const;
export type PrivacyRequestType = (typeof PRIVACY_REQUEST_TYPES)[number];

/**
 * `waiting`: an export being made, or a deletion in its hold (it can be cancelled until
 * `holdUntil`). An export ends `ready` (downloadable until `expiresAt`), then `expired`; a
 * deletion ends `done` or `cancelled`. `failed`: it stopped with nothing changed (a deletion is
 * tried again each day).
 */
export const PRIVACY_REQUEST_STATUSES = [
  'waiting',
  'ready',
  'done',
  'cancelled',
  'failed',
  'expired',
] as const;
export type PrivacyRequestStatus = (typeof PRIVACY_REQUEST_STATUSES)[number];

/** An export or a deletion: of an account, or (a deletion) of one of its profiles. */
export const PrivacyRequest = z.object({
  id: zId,
  type: z.enum(PRIVACY_REQUEST_TYPES),
  accountId: zId,
  /** A deletion of one profile, else null: kept until the privacy screens' prototype. */
  profileId: zId.nullable(),
  status: z.enum(PRIVACY_REQUEST_STATUSES),
  /** Who asked: a member's or an operator's user ID, or `system`. */
  askedBy: z.string(),
  /** One of the kernel's `ACTOR_KINDS`, or a kind a package adds. */
  askedByKind: z.string(),
  askedAt: z.iso.datetime(),
  /** A deletion: it runs then, unless cancelled before. */
  holdUntil: z.iso.datetime().nullable(),
  /** A ready export: downloadable until then. */
  expiresAt: z.iso.datetime().nullable(),
  /** When it stopped waiting: ready, done, cancelled or failed. */
  endedAt: z.iso.datetime().nullable(),
});
export type PrivacyRequest = z.infer<typeof PrivacyRequest>;

/**
 * The app's privacy screen, under `APE_APP_URL`: the "ready" and "deletion asked" emails link
 * here, and an account Owner downloads and a member cancels there, signed in.
 */
export const PRIVACY_SCREEN_PATH = '/account/privacy';

/**
 * Downloading a ready export's ZIP (not JSON, so outside the route schemas): its account's
 * Owner, signed in. Answers 403 to anyone else, 409 while it isn't ready, 410 once expired.
 */
export const EXPORT_DOWNLOAD_PATH = '/v1/privacy/requests/:requestId/download';

/** The console's Owner downloads any account's ready export: an audited read. */
export const ADMIN_EXPORT_DOWNLOAD_PATH = '/v1/admin/privacy/requests/:requestId/download';

const accountParams = z.object({ accountId: zId });
const requestParams = z.object({ requestId: zId });
const deletionBody = z.object({
  /** Delete this profile, else the account: kept until the privacy screens' prototype. */
  profileId: zId.optional(),
});
const listQuery = cursorQuery.extend({ cursor: zId.optional() });
const roles = ['owner'] as const;

/** The product's privacy days, for the words that name them. */
export const PrivacySettings = z.object({
  /** Days a deletion waits before it runs, so it can be cancelled. */
  holdDays: z.number(),
  /** Days a ready export can be downloaded. */
  exportDays: z.number(),
});
export type PrivacySettings = z.infer<typeof PrivacySettings>;

export const getPrivacySettings = route({
  method: 'GET',
  path: '/v1/privacy/settings',
  person: true,
  name: 'get_settings',
  response: PrivacySettings,
  description:
    "The product's privacy days: how long a deletion is held before it runs, and how long a ready export can be downloaded. Any signed-in person.",
  closedBecause: "A person's privacy request",
});

export const askExport = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/privacy/exports',
  name: 'request_account_export',
  params: accountParams,
  response: PrivacyRequest,
  description:
    "The account's Owner asks for a ZIP of everything it holds. Needs a sign-in within the last 10 minutes. It is made on the worker; its Owners get an email when it is ready. Asking again while one is being made answers that one.",
  closedBecause: "A person's privacy request",
});

export const askDeletion = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/privacy/deletions',
  name: 'request_account_deletion',
  params: accountParams,
  body: deletionBody,
  response: PrivacyRequest,
  description:
    "The account's Owner asks to delete the whole account; a member may delete one of its profiles. Needs a sign-in within the last 10 minutes. It stops being used at once and is deleted after the product's hold, unless cancelled before; its members get an email now and when it is done. Asking again during the hold answers the waiting request.",
  closedBecause: "A person's privacy request",
});

export const listPrivacyRequests = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/privacy/requests',
  name: 'list_account_requests',
  params: accountParams,
  query: listQuery,
  response: page(PrivacyRequest),
  description: "The exports and deletions of one of the signed-in member's accounts, newest first.",
  closedBecause: "A person's privacy request",
});

export const cancelPrivacyRequest = route({
  method: 'POST',
  path: '/v1/privacy/requests/:requestId/cancel',
  name: 'cancel_account_deletion',
  params: requestParams,
  response: PrivacyRequest,
  description:
    "Cancel a deletion in one of the signed-in member's accounts while its hold lasts: the account or profile is in use again, and nothing is deleted.",
  closedBecause: "A person's privacy request",
});

export const adminAskExport = route({
  method: 'POST',
  path: '/v1/admin/accounts/:accountId/privacy/exports',
  name: 'request_export',
  params: accountParams,
  response: PrivacyRequest,
  roles,
  action: { risk: 'low' },
  description:
    "The console's Owner asks for a ZIP of everything an account holds, without account membership. Its account Owners get an email when it is ready; the console's Owner can download it too (an audited read).",
  closedBecause: "An operator's console action",
});

export const adminAskDeletion = route({
  method: 'POST',
  path: '/v1/admin/accounts/:accountId/privacy/deletions',
  name: 'request_deletion',
  params: accountParams,
  body: deletionBody,
  response: PrivacyRequest,
  roles,
  action: { risk: 'high', alwaysHuman: true },
  description:
    "The console's Owner asks to delete an account or one of its profiles, without account membership: it stops being used at once and is deleted after the hold, unless cancelled before. Its members get an email now and when it is done.",
  closedBecause: "An operator's console action",
});

export const adminListPrivacyRequests = route({
  method: 'GET',
  path: '/v1/admin/accounts/:accountId/privacy/requests',
  name: 'list_requests',
  params: accountParams,
  query: listQuery,
  response: page(PrivacyRequest),
  roles,
  description: "An account's exports and deletions, newest first.",
  closedBecause: "An operator's console action",
});

export const adminCancelPrivacyRequest = route({
  method: 'POST',
  path: '/v1/admin/privacy/requests/:requestId/cancel',
  name: 'cancel_deletion',
  params: requestParams,
  response: PrivacyRequest,
  roles,
  action: { risk: 'low' },
  description: 'Cancel a deletion while its hold lasts: nothing is deleted.',
  closedBecause: "An operator's console action",
});
