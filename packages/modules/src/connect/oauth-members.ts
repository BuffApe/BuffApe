import { defineRequestState } from '@better-auth/core/context';
import { getOAuthProviderState } from '@better-auth/oauth-provider';
import { type ClientAudience, OAUTH_CONSENT_PATH } from '@buffcore/contracts/connect';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { IDENTITY_SQL } from '../identity/index.ts';

/**
 * OAuth for members' clients (the user door, CONNECT.md), beside the operators' rules in
 * `oauth.ts`. A client an Owner registered for members signs the person in and asks on the app's
 * page (`<app>/oauth/consent`), never the console's; its grant is one account's: the library's
 * consent and tokens carry the account as their reference ID, and an access token says it
 * (`account_id`). The member picks the account on the page when they belong to several; with
 * one, it is that one. With `user-door` off, a members' client is allowed by no one.
 */

/** Whose a client is, from its metadata: operators' unless it says members. */
export const audienceOf = (metadata: unknown): ClientAudience =>
  (metadata as { audience?: unknown } | null)?.audience === 'members' ? 'members' : 'operators';

/** Not an account: a members' client with none chosen matches no grant, so the page asks. */
const UNCHOSEN = 'unchosen';

/** The account the member chose on the page, for this request (the consent's answer). */
const chosenAccount = defineRequestState<string | null>(() => null);
/** Each client's audience, read once a request. */
const audiences = defineRequestState<Map<string, ClientAudience | null>>(() => new Map());

const notAMember = () =>
  new APIError('FORBIDDEN', {
    code: 'NOT_A_MEMBER',
    message: 'Only a member of the account can allow this.',
  });

async function audienceById(app: App, clientId: string): Promise<ClientAudience | null> {
  const known = await audiences.get();
  if (known.has(clientId)) return known.get(clientId) ?? null;
  const [row] = await app.orm.em
    .fork()
    .execute<{ metadata: unknown }[]>('select metadata from oauth_clients where client_id = ?', [
      clientId,
    ]);
  const audience = row ? audienceOf(row.metadata) : null;
  known.set(clientId, audience);
  return audience;
}

/** Whether the OAuth request in hand (the library's request state) is a members' client's. */
export async function forMembers(app: App): Promise<boolean> {
  const state = await getOAuthProviderState();
  const clientId = new URLSearchParams(state?.query ?? '').get('client_id');
  return clientId !== null && (await audienceById(app, clientId)) === 'members';
}

/**
 * The live accounts a person belongs to with an account role. Single rights with none (an
 * invitation to one part) never open the user door, which acts on the whole account.
 */
export async function liveAccountsOf(app: App, userId: string): Promise<string[]> {
  const rows = await app.orm.em.fork().execute<{ account_id: string }[]>(
    `select m.account_id from ${IDENTITY_SQL.members} m
     join ${IDENTITY_SQL.liveAccounts} a on a.id = m.account_id
     where m.user_id = ?`,
    [userId],
  );
  return rows.map((r) => r.account_id);
}

/**
 * The grant's reference ID (the library's `consentReferenceId`): for a members' client, the
 * account chosen on the page, else the member's one account; none for an operators' client.
 */
export async function grantReference(app: App, userId: string): Promise<string | undefined> {
  if (!(await forMembers(app))) return undefined;
  const chosen = await chosenAccount.get();
  if (chosen) return chosen;
  const accounts = await liveAccountsOf(app, userId);
  return accounts.length === 1 ? accounts[0] : UNCHOSEN;
}

/** The console's sign-in and consent page, where the library sends everyone. */
const consolePage = (app: App) =>
  `${app.env.APE_ADMIN_URL.replace(/\/+$/, '')}${OAUTH_CONSENT_PATH}`;
const appPage = (app: App) => `${app.env.APE_APP_URL.replace(/\/+$/, '')}${OAUTH_CONSENT_PATH}`;

/** The app's page instead, when the library sends a members' client's person to the console's. */
async function onTheApp(app: App, url: string | undefined): Promise<string | undefined> {
  const theirs = consolePage(app);
  if (!url?.startsWith(`${theirs}?`)) return undefined;
  const clientId = new URL(url).searchParams.get('client_id');
  if (!clientId || (await audienceById(app, clientId)) !== 'members') return undefined;
  return `${appPage(app)}${url.slice(theirs.length)}`;
}

const isRedirect = (value: unknown): value is { redirect: true; url: string } =>
  typeof value === 'object' &&
  value !== null &&
  (value as { redirect?: unknown }).redirect === true &&
  typeof (value as { url?: unknown }).url === 'string';

/** The members' rules on the library's paths. */
export function membersRules(app: App) {
  return {
    id: 'buffcore-mcp-members',
    hooks: {
      before: [
        {
          // A members' client is allowed by a member, in an account they belong to.
          matcher: (ctx) => ctx.path === '/oauth2/consent',
          handler: createAuthMiddleware(async (ctx) => {
            if (!(await forMembers(app))) return;
            if (!app.product.features.includes('user-door')) throw notAMember();
            const session = await getSessionFromCtx(ctx);
            // Signed out, the library refuses; a denial needs no account.
            if (!session || ctx.body?.accept !== true) return;
            const accounts = await liveAccountsOf(app, session.user.id);
            const asked: unknown = ctx.body?.account_id;
            const account =
              typeof asked === 'string' ? asked : accounts.length === 1 ? accounts[0] : undefined;
            if (!account || !accounts.includes(account)) throw notAMember();
            await chosenAccount.set(account);
          }),
        },
      ],
      after: [
        {
          // Wherever the library sends a members' client's person to sign in or answer: the app.
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            if (isRedirect(returned)) {
              const url = await onTheApp(app, returned.url);
              return url ? ctx.json({ ...returned, url }) : undefined;
            }
            if (!isAPIError(returned)) return undefined;
            const url = await onTheApp(
              app,
              ctx.context.responseHeaders?.get('location') ?? undefined,
            );
            if (url) throw ctx.redirect(url);
            return undefined;
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
