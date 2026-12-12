# APIs, MCP and connected apps

How a BuffCore app talks to scripts, AI assistants and other apps. One module delivers it: `connect`.

**The requirement:** any app made with BuffCore can talk to any other, with API and MCP (Model Context Protocol) built into the core.

## One action, four doors

Every business action is one function ([AUTOMATION.md](AUTOMATION.md)) with one key, `<package>.<name>`. The admin button, the REST API, an MCP tool and an AI agent all call that same function, with the same role check, the same rules and the same audit. Nothing is built twice.

```
admin button ──┐
REST API ──────┤
MCP tool ──────┼──▶ action ──▶ role check ──▶ rule ──▶ run ──▶ audit
AI agent ──────┘
```

| Door | Used by | Signs in with | From |
|---|---|---|---|
| Admin button | Operators | A session with 2FA | v0.1 |
| REST API | The product's apps, scripts, other apps | A session; a device's grant in profile mode (v0.5: only routes whose `actors` name its kinds, [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#devices-in-profile-mode)); an API key (v0.6; OAuth client credentials for apps come with connected apps, v0.7) | v0.1 |
| MCP tool | An operator's AI client (e.g. Claude, ChatGPT, an IDE) | OAuth, as that operator | v0.6 |
| AI agent | The app's own business agents | An agent run, audited as `agent` | v0.4 |

- **Rules cover every caller** (F2.4): agents, MCP clients, API keys, machine keys, connected apps, and people too when an Owner's rule says so. With no rule, a person runs and a machine or an agent waits for a person ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)).
- **Approvals never come through a machine door.** Approving an inbox item, changing a rule or a dial, creating credentials and connecting apps happen only in the admin console, by a person. An AI client can ask; it can never approve its own request.

  The studio's development choices are separate: Autopilot can sign Brand and Prototype choices for a person. A plan approval (the assistant's approved plans) is a person's at every development level ([WORKBENCH.md](WORKBENCH.md)).

- **The audit row** names the action's key, the door and the credential, and the person or app it acts for; for an approved call, who asked.
- `X-Account-Id` is for [member sessions](IDENTITY_ACCESS.md#acting-account). API keys, MCP clients and agents keep their credential's scope and ignore the header. Operators in the console get `403 forbidden` if they send it on a route without `:accountId`.

**How it is built (`@buffcore/server`).** Every route has a `name`, unique in its package; its key `<package>.<name>` names it at every door: the audit row, rules and approvals, `runAction(ctx, key, { params, query, body })`, an agent's tool and the MCP tool (`<package>_<name>`). The HTTP route and `runAction` share one pipeline; an agent's tools and a person's approval of a waiting call use `runAction`, which also checks the input against the route's schemas.

- **Access** (`checkAccess`, then the rights step): roles for operators and their API keys (actor `client`); on a route that acts on a part of an account (`part`), the caller's right there, answered by identity ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#rights-in-an-account-w9)). A machine door (an API key, an MCP client: the actor's `via`) or an agent reaches only routes a module offers (`mcp: true`), public ones included, and only when the product lets out every sensitive kind the route `carries` (`connect.allowOut`, none by default); otherwise `403 forbidden` with `details: { offered: false }` or `{ carries: [...] }`. An agent has no roles: its code names its tools, and each action's rules govern it.
- **Context-dependent validation** (`handle(route, handler, { check })`) runs with the route's own context after access and before rules. Use it when a route needs product settings to decide whether to accept input before a rule can save it for approval.
- **Person routes** declare `person: true` for a route about the signed-in person. The acting-account header never needs a route right here and still needs a valid selection. A person handler receives the caller without the selection, so `callerAccountId` returns the default account there; it works from the caller's identity and leaves account choices to account routes. Public routes also skip the implicit account right check. Explicit `part` checks still apply.
- **The rule step:** every call to an action, at every door, asks the `rules` package (its answer to `rules.step`, the only one read) with the key, the action's mark and the checked input. It runs, waits for a person (`202 { waiting: { itemId, displayId } }`, replayed as 202 for the same `Idempotency-Key`) or is refused (`403 rule_refused`). A call a person approved runs past it (`ctx.approval`). Reads run directly.
- **The audit:** operator writes, every write through a door or by an agent (a waiting call is `ok` with `detail: { waiting: <itemId> }`, a refused one `denied`), every call a person approved (as who asked, with `detail: { approval, approvedBy }`) and named sensitive reads, each as `action: '<package>.<name>'`. The row's `via` names the door and the credential: `api-key:<key>` or `mcp:<client>`.
- **Lookups:** `findRoute(app, '<package>.<name>' | route)`; `reachableRoutes(app, actor)`, the routes an actor may call (an MCP client's tools).

## The AI door

Every route has an English `description` for an AI reading only that text: what it does, what to pass, what comes back and when to use it (one to three sentences, at least 40 characters). OpenAPI, MCP tools and agents show it. Set `mcp: true` to offer the route to machines and agents, or `closedBecause` with a short, honest reason it stays closed; never both. Admin routes follow the same rule. `aiDoorProblems` from `@buffcore/server` lists missing or thin descriptions, missing doors and conflicting declarations.

## REST API (v0.1)

Every app already speaks REST with Zod schemas ([MONOREPO.md](MONOREPO.md)). BuffCore fixes the conventions now, because they are hard to change later:

| Convention | Rule |
|---|---|
| Prefix | `/v1` on every route. New fields are additive; anything breaking needs upgrade notes ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md)). |
| Description | OpenAPI 3.1, generated from the route schemas, at `/v1/openapi.json` (signed-in callers only in production) |
| Pagination | Cursors: `?cursor=…&limit=…` returns `{ items, nextCursor }` |
| Errors | One shape: `{ code, messageKey, message?, details }`. Clients show the message key through `t()` in the reader's language ([LOCALIZATION.md](LOCALIZATION.md)); a client whose catalogs lack the key (a module's error) shows `message`, the server's sentence in the same language (`ApiCallError.text(t)` does both). |
| Idempotency | Every write accepts an `Idempotency-Key` header. Repeating the write within 24 hours in the same account returns the first result. The SDK sends a key automatically. A route whose answer holds a secret (a token) sets `noReplay: true` in its schema, and its answer is never kept to replay. |
| Request ID | On every response, and carried into jobs, logs and AI calls |
| Rate limits | Per caller (session, API key or MCP client), and per client address for anyone else, with a tighter one on sign-in; `429` with `Retry-After` ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#security-headers-and-limits)) |

## Machine credentials (v0.6)

**API keys** for scripts and server-to-server calls (BuffCore's own `api_keys` table, `connect/api-keys.ts`):

- **An operator's, made by an Owner** in Admin › API keys (`POST /v1/admin/api-keys`, always human, audited without the key) with a name, an expiry (90 days by default, a year at most) and roles, each one that exists and that its maker holds (an Owner holds them all).
- **Shown once** (`sk_api_…`) and stored only as a SHA-256 hash, with its first characters to tell keys apart. Logs and error reports scrub `sk_…` keys from any text.
- **Sent as `x-api-key`** (redacted from logs): the request is a `client` with the key's roles through the door `api-key`, so the door rules, roles, the action's rules and the audit (`via` `api-key:<key>`) apply as to any machine, and rate limits count per key. A request with `x-api-key` is the key's, even with a session cookie.
- **Works while** it is neither revoked nor expired and its operator is active, carrying only the roles they still hold; otherwise every route, public ones too, answers `401 api_key_invalid`. Revoking takes effect on the next request; "last used" moves at most once a minute.
- **Known limit:** a key that doesn't work is refused before rate limiting, so wrong keys aren't throttled (as with device grants). A key is 256 random bits, so guessing gets nowhere, but each try costs one indexed lookup.
- **Not built:** keys limited to named actions. An API key is its operator's, with a subset of their roles; a key an account holds is a [machine key](#machine-keys-v07).

**Gateway keys** (with `ai-gateway`) are the second kind, in the same table: made by an Owner, no roles, shown once (`sk_gw_…`) and sent as `Authorization: Bearer`, as OpenAI clients do. Only the gateway's routes (under `/v1/gateway`, by the route matched, never the raw URL) take one, and they take nothing else: an API key, or no key, is refused there in OpenAI's shape (`401 invalid_api_key`), and a gateway key anywhere else is `401 api_key_invalid`. A gateway key stops when its operator is no longer an Owner. The gateway reads the key behind a request with `gatewayKeyOf(ctx.actor)` (`@buffcore/modules/connect`); each of its calls is logged under the key, and Admin › API keys shows each key's spend this month ([AI_GATEWAY.md](AI_GATEWAY.md#over-http-v06)).

**OAuth 2.1 for MCP clients** (with `mcp-server`; `@better-auth/oauth-provider` is the authorization server, set up in `connect/oauth.ts`; client credentials for app-to-app come with connected apps, v0.7):

- **An Owner registers each client** in Admin › API keys (`POST /v1/admin/mcp-clients` with a name and redirect URLs: `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`, whose port may change). The answer holds the client's secret (`sk_ocs_…`), shown once. It is kept encrypted with `APE_ENCRYPTION_KEY`, not hashed: the library compares secrets in the clear when its tokens are opaque. Registering and revoking are always human and audited; the secret is never logged or replayed. The client's ID is its record's.
- **Dynamic client registration is off:** `/v1/auth/oauth2/register` answers `403 access_denied`, and the library's own client routes refuse every session. A client that can only register itself waits for Client ID Metadata Documents, which the MCP spec recommends.
- **Authorization code with PKCE (S256) only;** a plain challenge or none is refused, and the redirect URL must be one the client registered. The client sends its secret with HTTP Basic (`client_secret_basic`) to `/v1/auth/oauth2/token`.
- **The person signs in on the console:** the library sends the browser to `<admin>/oauth/consent` with the signed request; the person signs in with password and authenticator, sees the client's name (`GET /v1/auth/oauth2/public-client?client_id=…`) and allows it or not (`POST /v1/auth/oauth2/consent` `{ accept, oauth_query }`, answering the URL to send the browser back to). Only an active operator with two-step sign-in, signed in within their session length (12 hours by default), may answer; anyone else is refused (`NOT_AN_OPERATOR`). A client they allowed before gets a code without asking while their sign-in is fresh; an older sign-in is sent to the console page first.
- **Tokens are bound to `<api>/mcp`** (RFC 8707): opaque access tokens (`sk_oat_…`) for one hour and refresh tokens (`sk_ort_…`, scope `offline_access`) for 30 days, kept only as hashes. A token works while its operator is active with two-step sign-in and the sign-in that allowed it lasts: signing out, a password reset or revoking the client ends it at once, and the client can revoke its own (`/v1/auth/oauth2/revoke`).
- **The door `mcp`:** a request with `Authorization: Bearer sk_oat_…` is the operator's, `via: 'mcp'`, naming the client (`credentialId`), even with a session cookie, so the door rules, the action's rules and the audit (`mcp:<client>`) apply on every route. A token that doesn't work, or one for another resource, is `401 oauth_token_invalid` with `WWW-Authenticate: Bearer resource_metadata="…", error="invalid_token"`.
- **Metadata:** the MCP server's protected-resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource/mcp` names the authorization server `<api>/v1/auth`, whose metadata (RFC 8414) is at `/.well-known/oauth-authorization-server/v1/auth` (and under `/v1/auth/.well-known/…`), with no registration endpoint. `mcpChallenge(app)` from `@buffcore/modules/connect` gives the `/mcp` route its 401 challenge.

## Machine keys (v0.7)

Keys an account holds for the machines of one of its parts (a project's servers), with `machine-keys` on, in their own table `machine_keys` (`connect/machine-keys.ts`). The feature needs no other: on alone, it composes `connect` without Admin › API keys. BuffApe's box agents use them.

- **The product makes them in its own route:** BuffCore serves no route for them, so the product's or an extension's route decides who may make, list and revoke a part's keys, usually a route with `part` so the rights step checks the caller holds that right on the part. `createMachineKey(ctx, { part, name, expiresInDays })` from `@buffcore/modules/connect` refuses a part whose account isn't found or waits to be deleted (`not_found`); a key lasts a year at most. The answer holds the key (`sk_mc_…`), shown once, so its route sets `noReplay: true`; only its SHA-256 hash is kept. `listMachineKeys(ctx, part)` lists only the part's live account's keys and answers `not_found` when the part or its account is missing or deleted, and `revokeMachineKey(ctx, part, keyId)` stops one at its next request: `not_found` unless the key is that part's. Making and revoking each write one audit row naming the key and its part, never the key.
- **Deleting a part:** the product's path that deletes one calls `revokeMachineKeys(ctx, part)`, which revokes every live key of the part (each audited) and answers them; a key outlives its part otherwise. It never fails a deletion: it revokes the keys there with the feature on or off, and answers none where `connect` isn't composed. Deleting an account deletes its machine keys.
- **Removing an extension:** `ape remove` and `ape export` call `revokeExtensionIntakeKeys(ctx, extension)`, which revokes every live intake key of that extension in the development database as the system (no Owner check), each audited. On a server, deploy only warns about keys not yet revoked (expired keys count too), with extension names and counts in its JSON/MCP result's `warnings`; explicitly run `ape server revoke-intake <extension> <destination>` (or `ape intake revoke <extension>` inside its running release image) to revoke them, each audited as the system; composed extensions use their console section.
- **Sent as `x-machine-key`** (redacted from logs), alone: the request is the account's closed `machine` actor, `{ kind: 'machine', id: <key ID>, accountId, claims: { part } }`, even with a session cookie. A part-machine key reaches non-intake routes that are public or name it (`actors: ['machine']`); an intake key reaches only its extension's marked intake routes. Both kinds refuse member-only, operator-only and role-protected routes (403). Requests are rate limited per key.
- **A route for machines** names the kind and checks the part in its handler: `await requireMachinePart(ctx, { type: 'project', id: params.projectId })` is `403 forbidden` unless the request is a machine of exactly that part and the key's account still holds it. It reads the part's live account; a missing part or account answers `not_found`. It doesn't declare `part`: a machine holds no right, so the rights step would refuse it. `machineOf(ctx)` answers the key, the account and the part, or null. The door rules (`mcp`, `carries`, `connect.allowOut`) don't apply to a machine, so such a route answers only what the machine needs. The playground's: `apps/playground/src/modules/notes/machine.ts` (a read).
- **A machine's call to an action meets rules as an API key's does** (W20, [AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)): it waits for a person unless a rule lets `machines` run it, an always-human action always waits for an Owner, and its writes are audited, naming the key. A product whose action a machine should run gives the default rule for it: `contributes: [defaultRules.add({ action: 'projects.report_status', who: ['machines'], do: 'run' })]` (from `@buffcore/modules/rules`). Approving a held call checks its key still works (not revoked or expired, its account live; else `409 requester_gone`), and the call goes with its account, never with a profile.
- **Works while** it is neither revoked nor expired and its account is live; otherwise `401 api_key_invalid` on every route, as an API key. A machine key in `x-api-key` or as a Bearer, and any other key in `x-machine-key`, are refused the same way. Admin › API keys lists operators' keys only.
- **With the feature off,** `connect` adds no `machine` kind, doesn't read `x-machine-key` and deletes no machine keys with an account, so a product may add its own `machine` kind (read as a machine unless it says `rulesAs: 'people'`, and answering `requesterLive` for itself, [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#actors)); it must remove that kind before turning the feature on, or the app stops at start.

**Extension intake (SE3, `machine-keys` on).** In the extension's own console route, call `createIntakeKey(ctx, { extension, name, expiresInDays, accountId? })` from `@buffcore/modules/connect`. Omit `accountId` for a product-held key; otherwise the account must be live. The answer is `{ key, secret }`, shown once and stored hashed. The helpers require an operator holding `owner`, with no machine door and no preview; the console route marks its credential action `alwaysHuman: true` and sets `noReplay: true`. `revokeIntakeKey(ctx, extension, keyId)` revokes only that extension's intake key; creation and revocation audit without the secret. `listIntakeKeys(ctx, extension)` lists that extension's keys newest first, including expired and revoked keys, without secrets or hashes. All three helpers enforce the same Owner rule and refuse another extension's context. Expiry is 1–365 days.

An extension marks receiving contracts `intake: true` and `actors: ['machine']`; `ape check compatible` lists their keys, methods and paths in text and JSON (`intake`). Send the credential as `x-machine-key`. A live intake key reaches only that extension's marked routes, including through internal calls; every other route is 403, even public ones. Plain part-machine keys cannot enter intake routes. Revoked, expired and deleted-account keys are 401. `machineOf(ctx)` includes `extension`, `part: { type: 'extension', id: extension }` and the optional account (`accountId: null` for a product-held key); ordinary part machines have no `extension`.

See [Jobs and flows acting for an account](EXTENSIONS.md#jobs-and-flows-acting-for-an-account) for what a key-only event passes to a hook.

## The user door (v0.7)

A product's members, not only its operators, let their own AI client or a key act for them. Off by default.

- **Turning it on:** add `'user-door'` to `features` (it needs `mcp-server`, `api-keys` and `in-app-notifications`). Offer the member routes their clients should reach (`mcp: true`; the playground offers `notes.count_notes`, which an operator's client reaches too, so it says nothing of a note), and give the app the screens: `SettingsScreen`'s `onAiClients` opens `ClientsScreen` (which opens `KeysScreen`), `NotificationsScreen` takes `asks`, and the app serves `ClientConsentScreen` at `/oauth/consent` with the page's own query (`apps/playground/app/src/app/oauth/consent.tsx`). In Admin › API keys an Owner then registers a client for "Members, in the app".
- **Clients:** a client's `audience` is `operators` (the default) or `members`, kept in its record's metadata. A members' client's sign-in and consent are the app's: the sign-in library sends everyone to the console's page, and `oauth-members.ts` sends a members' client's person to `<app>/oauth/consent` with the same signed query. Only a member of the account allows it (`403 NOT_A_MEMBER` otherwise, an operator included); an operators' client still needs an operator (`NOT_AN_OPERATOR`). A client never gets a token for the other audience.
- **Grants:** one per account, the library's consent with the account as its reference ID; the page asks which account only when the member has several (the SDK's `oauthConsent(accept, query, accountId)`). The token carries `account_id` and acts as `{ kind: 'member', id, accountIds: [account], via: 'mcp', credentialId: <client> }` while they still belong to the live account; tokens and expiry are the operators' (one hour, refresh 30 days, ending with the sign-in or the client's revocation). `GET /v1/accounts/:accountId/ai-clients` lists them, `DELETE …/ai-clients/:clientId` ends one there at once.
- **Member keys:** `POST /v1/accounts/:accountId/keys` makes one (`sk_mb_…`, shown once, a year at most, kept as a hash in `member_keys`), `GET` lists the live ones, `DELETE …/keys/:keyId` revokes; making and revoking are audited. In `x-api-key` it signs in as `{ kind: 'member', accountIds: [account], via: 'api-key', credentialId: <key> }`, refused (`401`) once revoked, expired, or its member has left the account.
- **Every call** goes through the same access and rights check, rules and audit as the member's, naming the client or key (`via`); for a route without a part, in an account other than the member's current primary account, the member must hold the route's right there (an Owner or a member alone in it holds every right; roles name the keys in `accountRoles`), rate limited per client and member (a grant) and per key. The member's own routes are never offered: a client or key can't manage the door.
- **Asks first:** a call that waits by default (no rule held it, or an always-human action) waits for that member, not an Owner ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)): an `own_ask` inbox item with the reserved approver `requester`, an in-app message (`notifications.ask`), and `GET /v1/me/asks`, `POST /v1/me/asks/:itemId/approve|decline` in the app. Approving checks the client or key and the membership, then runs it once as them; the console's Approvals never lists it. A rule that names its own approvers keeps them.
- **Deleting an account** deletes its grants, their tokens and its member keys.

## The app's MCP server (v0.6)

Every BuffCore app with `mcp-server` on serves one MCP endpoint, `/mcp` on the API (`connect/mcp.ts`), for operators' AI clients. A client signs in with OAuth as an operator ([above](#machine-credentials-v06)) and acts within that operator's roles.

| MCP | Is | Example |
|---|---|---|
| Tools | The offered routes (`mcp: true`) the caller reaches (`reachableRoutes`): `<module>_<name>`, the route's `description`, `readOnlyHint` on reads | Pause a profile; list sets awaiting approval |
| Prompts | The app's playbooks ([AUTOMATION.md](AUTOMATION.md)), read through their routes, so only for those who may read them (an Owner); none without `automation` | The support playbook |
| Resources | None: every offered route is a tool, reads included (read-only tools). Resources come when a client needs them | |

- **Streamable HTTP, stateless:** each `POST /mcp` gets a server of its own for its caller and a JSON answer; there is no session, and `GET` and `DELETE` answer `405`.
- **Only an MCP client's token** (`Authorization: Bearer sk_oat_…`, the door `mcp`). Anything else, including a session cookie or an API key, gets `401` with `WWW-Authenticate: Bearer resource_metadata="…"`, which leads the client to the metadata and the sign-in.
- **A call is the route's own request,** made in-process (`fastify.inject`) with the caller's token, so access, the door rules, the action's rules, idempotency, rate limits and the audit are the route's. A tool's input is the route's parts, `{ params, query, body }`, as agents' action tools take them; the path parameters are checked against the route's schema before the request is made, so no value moves it onto another route.
- **The answer is the route's answer,** as JSON text; a refusal or failure is the route's error body with `isError`. A name that is no tool of the caller's (a route no module offers, or one their roles don't reach) is an `Unknown tool` error.
- `tools/list` can show a tool whose route returns `403 forbidden` if the member's MCP grant lacks the right in its account.
- **Marked, not automatic.** A route joins MCP only when its module marks it. Its `description` is what the AI reads.
- **The rules apply.** An MCP call is an AI acting for the signed-in operator: with no rule, an action waits in the inbox as a Draft or Ask first (`{ waiting: { itemId, displayId } }`); an Owner's rule may run it at once (say, up to an amount) or refuse it. An always-human action never runs at once, so a person approves each call.
- **The data rule.** An outside client may send what it receives to its AI company. So, as with a purpose class, the product lists which sensitive kinds may leave through `connect` (MCP, API keys, connected apps): `connect: { allowOut }` in `buffcore.config.ts`, none by default. A route that `carries` a kind not listed stays closed to machines and agents ([above](#one-action-four-doors), [PRIVACY_SECURITY.md](PRIVACY_SECURITY.md)). Example (a tutoring app): no sensitive kind may leave, so child content, learning records, contact details and need statements never do.
- **Sensitive reads** through MCP are audited like the same read on a screen.
- **From a browser** (MCP Inspector signs in from its page): the OAuth metadata documents, the token and revocation endpoints and `/mcp` answer any origin, without cookies, exposing `WWW-Authenticate`; every other route answers only the console and the app.

**Example.** An action marked for MCP (the profiles module's, abridged):

```ts
export const pauseProfile = route({
  method: 'POST',
  path: '/v1/admin/profiles/:profileId/pause',
  params: z.object({ profileId: zId }),
  response: ProfileAccess,
  roles: ['owner'],
  name: 'pause_profile',
  action: { risk: 'low', alwaysHuman: true },
  mcp: true,
  description: 'Pause a managed profile until it is resumed: …',
});
// Bound with what its AI draft says it changes: handle(pauseProfile, handler, { describe })
```

An operator's MCP client sees it in `tools/list` (abridged); an action's description says it waits:

```json
{
  "name": "profiles_pause_profile",
  "description": "Pause a managed profile until it is resumed: … Through MCP it never runs at once: it waits for a person to approve it in the inbox, answering { waiting: { itemId, displayId } }, or is refused.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "params": {
        "type": "object",
        "properties": { "profileId": { "type": "string", "format": "uuid" } },
        "required": ["profileId"]
      }
    },
    "required": ["params"]
  },
  "annotations": { "readOnlyHint": false }
}
```

A call (`{ "params": { "profileId": "…" } }`) answers `{ "waiting": { "itemId": "…", "displayId": "IN-…" } }`: the route's `202`. A person approves the AI draft with one click, and it runs as the MCP client that asked, with that person as its approver ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)).

### What BuffCore offers (v0.6)

BuffCore's own offered routes, none carrying a sensitive kind, so they are open with nothing let out: the Owner's, and who can do what in an account for whoever holds that right there. A test lists them (`packages/modules/src/offered.test.ts`), so any change shows in review. Approvals, changing a rule or a dial, credentials, operators, invite codes and rights are never offered.

| Tool | Route | Gives |
|---|---|---|
| `inbox_list_items` | `GET /v1/admin/inbox` | The inbox list: subjects, which never name a person; never an item's detail or note |
| `inbox_reply_to_report` | `POST /v1/admin/inbox/:itemId/reply` | Reply to a report in Support. High risk, so a call waits in Approvals as a Draft, saying whom it emails, until a person edits and sends it. It carries nothing: the reply is the caller's words, and the report's text stays unread |
| `content_list_sets` | `GET /v1/admin/content/sets` | Content sets; `state=in_review` for those waiting for approval |
| `ai_get_call_totals`, `ai_get_usage` | `GET /v1/admin/ai/calls/totals`, `/usage` | AI cost totals and usage |
| `automation_list_dials` | `GET /v1/admin/automation/dials` | Each action's dial and its record |
| `automation_list_playbooks`, `automation_read_playbook` | `GET /v1/admin/playbooks`, `/:area` | The playbooks |
| `analytics_get_counts` | `GET /v1/admin/analytics` | Counts over the last 30 days: people active, live sessions and their minutes, people by language; never a person |
| `ops_list_switches`, `ops_switch_off`, `ops_switch_on` | `GET /v1/admin/ops/switches`, `POST …/:switch/off`, `…/on` | Kill switches. Switching is always human: a call waits in Approvals, saying what it changes, until a person approves it |
| `ops_get_status` | `GET /v1/admin/ops/status` | Service status |
| `errors_list_groups` | `GET /v1/admin/errors` | Error groups with scrubbed titles and counts; not their occurrences |
| `connect_look_up_display_id` | `GET /v1/admin/display-ids/:displayId` | The record a display ID names, as `{ type, id }` only |
| `identity_resend_email_check` | `POST /v1/admin/accounts/:accountId/members/:userId/email-check` | People: a new code to a member who hasn't confirmed their address. Always human; its draft names the account by display ID, never the address |
| `identity_list_rights` | `GET /v1/accounts/:accountId/rights` | Who can do what in an account (W9), for whoever holds that right there: its roles and each member's role and rights, by user ID, never a name. Read-only: changing rights is a person's, in the console |
| `profiles_pause_profile`, `profiles_resume_profile` | `POST /v1/admin/profiles/:profileId/pause`, `…/resume` | People: pause a profile (its devices refused, no new live session; nothing deleted) and resume it. Always human; the answer is `{ pausedAt }` only |
| `devices_remove_device` | `DELETE /v1/admin/devices/:deviceId` | People: remove a device in profile mode. Always human; its draft names the account by display ID, never the device's name |

### What the `publish` extension offers (content, CT5)

With `@buffcore/publish` added, records (docs, posts, pages) are written through these, under the operator roles it adds: `writer` (reads, drafts, asks an editor) and `editor` (also publishes, takes down, schedules, rolls back); the Owner holds both. A key or client carries only the roles it was given, so a writer's key never publishes. Each write's dial follows its risk: Ask first for a low-risk one, Draft for a high-risk one. Publish, schedule, a request and an update name the draft's `revision` the caller read (an update sends the record's `draftVersionId` as `baseVersionId`); once anyone saved since, they are refused with `draft_stale`. Deleting a record is the Owner's, in the console, and never offered.

| Tool | Route | Roles | Gives |
|---|---|---|---|
| `publish_list_records`, `publish_get_record` | `GET /v1/admin/ext/publish/records`, `…/:itemId` | writer+ | Records with path, title and status; one with its draft's (or live) content, its draft's `revision` and its open request to publish (`requested`) |
| `publish_list_requests` | `GET /v1/admin/ext/publish/requests` | editor+ | The open requests to publish: the record, the note, who asked and when |
| `publish_create_record`, `publish_update_record` | `POST /v1/admin/ext/publish/records`, `PUT …/:itemId` | writer+ | A new draft, or the record's draft replaced (naming the draft it started from; a save cancels a schedule). Low risk: Ask first |
| `publish_request_publish` | `POST …/:itemId/request-publish` | writer+ | Ask an editor to publish the draft, with an optional note: one inbox item, left open by later saves and resolved when the record publishes. Low risk: Ask first |
| `publish_publish_record`, `publish_unpublish_record`, `publish_schedule_record`, `publish_roll_back_record` | `POST …/:itemId/publish`, `…/unpublish`, `…/schedule`, `…/roll-back` | editor+ | Go live, take down, set or clear the publish time, put back the version live before. High risk: a Draft a person edits and approves |

- **The display-ID lookup** answers a record's type (its entity's name: `account`, `profile`, `inbox_item`, `content_set`, `generation_run`, or a product's own) and ID, asking every table that has display IDs, as written or in capitals. An assistant told "pause L-2291" finds the profile's ID without reading anything about the person.

## Product discovery (AO3)

`connect.describe_product` (`GET /v1/connect/product`, MCP tool `connect_describe_product`) lists the installed packages, their actions and reads with AI descriptions and door declarations, extension `offers`/`uses` and their providers and consumers, and installed sending channels. Email appears with `notifications`, push with `push`; these are capabilities, not a provider-health or delivery guarantee. It returns capability keys and metadata, never addresses, provider settings or consent evidence.

Products explicitly map channels to consent kinds with `discoveryChannels` from `@buffcore/modules/connect`, in a module's `contributes`:

```ts
discoveryChannels.add({
  email: { module: 'notifications', consent: 'weekly_email' },
  push: { module: 'push', consent: 'reminders' },
});
```

An extension adds a channel under its own prefix, e.g. `'courier.message': { module: 'courier', consent: 'courier_updates', action: 'courier.send' }`. The package and sending action must be installed, and the extension must offer that action. Missing packages, missing actions and unoffered extension actions add no channel. A channel without a consent mapping never counts as agreed.

`connect.list_reachable` (`GET /v1/admin/accounts/:accountId/people/:userId/channels`, MCP tool `connect_list_reachable`) uses People's existing Owner role and audits the read. It returns `{ channels: [<key>, ...] }` for that account member only: consent's own read must show an active, configured account consent given by that person. Another member's consent, profile consent and withdrawn records never opt them in. Without consent composed it returns no channels. It gives no address or phone number, and never changes consent or authorizes a send; sending still meets recipient policies, preferences and action rules.

`connect.describe_product` also works through `actionTools`, with the same `runAction` pipeline and purpose-class data limits as actions; a read returns `{ done: <answer> }` without an approval step. A read behind roles, such as `connect.list_reachable`, is never an agent tool: an agent has no roles, and a read has no rule to stop it, so `actionTools` and `proposeAction` refuse it. Consent writes remain closed to machine doors.

## MCP for building: `ape mcp` (v0.1)

A local MCP server for coding agents (the idea behind Laravel Boost), run by `ape mcp` on a development machine. It offers:

- the app inventory (`ape manifest`), routes and the database schema;
- read-only queries on the development database, which holds synthetic seed data only;
- recent errors and logs;
- test runs;
- search over BuffCore's docs.

**Never in production:** it refuses to start outside development. It replaces the old `ape-dev` idea; `ape-ops` became the app's MCP server above ([AI_NATIVE.md](AI_NATIVE.md)).

## MCP as a client (when an agent needs one)

- **Agents in the `ai` module may use outside MCP servers as tools** (e.g. Stripe's), from an allowlist per purpose in the product's configuration.
- **The purpose class decides what data may flow to them,** as it does for AI providers ([AI_GATEWAY.md](AI_GATEWAY.md)).
- **Logged and tested like any tool:** calls appear in the agent run's steps; in tests, agent fixtures stand in, so no outside server is called.

## Webhooks (v0.5; v0.7)

**Signed delivery (SE3).** `sendWebhook(ctx, { url, secret, event, payload })` from `@buffcore/modules/connect` returns `{ id }` after queueing. Call it in the extension's handler or job, with connect composed; its business action still decides permission and approval. The URL must use HTTPS outside development, contain no URL credentials and name one of the extension's `hosts`; development permits HTTP only to `localhost` and `127.0.0.1`. Invalid protocols are refused before queueing with `validation_failed` and a translated reason in `details.url`. The worker rechecks through `outbound(ctx)`, refuses redirects, POSTs JSON `{ event, payload }`, and signs the exact bytes as `webhook-id`, `webhook-timestamp`, `webhook-signature` (`v1,<base64>`, HMAC-SHA256 of `id.timestamp.body`, the secret's `whsec_<base64>` bytes). The signing secret must decode to between 24 and 64 bytes. The ID is stable across retries and each timestamp is fresh. `verifyWebhook('standard', { headers, body }, secret)` checks it with the existing five-minute tolerance.

**Public HTTPS only (FU6).** At each delivery attempt, the worker resolves the host and checks every returned address, then passes the whole checked set through `@buffcore/server`'s additive `HttpRequest.address` (one IP or an array). Its lookup returns only that set, so Node can fall back between checked IPv6 and IPv4 addresses without another DNS resolution, keeping the original Host header and TLS name and certificate checks. HTTPS accepts any port. Loopback, private, link-local, CGNAT, metadata, unspecified, multicast, reserved and documentation addresses are refused, including IPv4-mapped IPv6; IPv6 must be global unicast or mapped public IPv4. Transition ranges that can embed private addresses are refused too. Only `APE_ENV=development` permits HTTP, only to `localhost` or `127.0.0.1`, and only when resolved to `127.0.0.1` or `::1`. Staging and tests follow production. Protocol, address and URL-credential refusals log a translated reason and the hostname only, retain an undelivered attempt with no HTTP status, and remove the queued request without retrying. DNS is never checked or cached at queue time.

Non-2xx, DNS and transport failures use the job queue's five tries and backoff (one minute, five, thirty, then two hours). The queue holds the URL, secret and serialized body encrypted with `APE_ENCRYPTION_KEY`; successful jobs are deleted, exhausted ones stay encrypted in the dead-letter queue. `connect_webhook_deliveries` keeps only ID, extension, hostname, event, attempts, last status and created/last-attempt/delivered times. Rows expire after 30 days through privacy's daily retention hook. It keeps neither URL paths nor request/response bodies nor signing secrets; job errors use a safe translated sentence. Endpoint subscriptions and Admin › Webhooks remain later work.

Rotating `APE_ENCRYPTION_KEY` makes queued deliveries unreadable; they fail and retry like any delivery.

- **Outgoing (v0.7):** an endpoint subscribes to event names ([EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md)). `sendWebhook` accepts a JSON-serializable payload, including free text; the extension must keep it within its declared data permissions. Deliveries are signed (HMAC), retried with backoff and logged. The first piece is `sendWebhook(ctx, …)`, for extensions (the standalone extensions' slice 3): signed, sent, retried and logged, to a URL the caller names. Endpoint subscriptions and Admin › Webhooks come later.
- **Incoming (v0.5):** one helper, `verifyWebhook(scheme, { headers, body }, secret)` in `@buffcore/server`, checks the signature on the raw body and refuses a timestamp more than 5 minutes off. Svix's scheme now (Resend's delivery events at `POST /v1/webhooks/resend`); Stripe's joins it with billing. It is a helper, not the `connect` module: the caller keeps the secret (a field of its service) and reads the event. Tests sign with `signSvix` from `@buffcore/server/testing`.

## Connected apps (v0.7)

Any BuffCore app can connect to another from Admin › Connections:

1. **Register each other** as OAuth clients (client credentials).
2. **Choose what is allowed:** the actions and resources the other app may use.
3. **Subscribe** to each other's webhooks.

The calling app uses the other app's REST API (described by its OpenAPI document) or its MCP server. The action's rules, the data rule and the audit apply as for any machine caller.

**Uses:**

- the BuffApe dashboard reading each project's status and usage;
- a tutoring app and a companion app for its teachers;
- a founder's apps sharing what they're allowed to.

## Scale

- "Sign in with ‹app›" across a founder's apps (OpenID Connect).
- A public developer portal.
- Third-party OAuth apps.

## Records

| Record | Holds |
|---|---|
| `api_keys` | Kind (API or gateway key), name, prefix, hashed key, operator, roles, expiry, last used, revoked |
| `oauth_clients`, `oauth_access_tokens`, `oauth_refresh_tokens`, `oauth_consents`, `oauth_resources` (and two the library keeps unused here) | The OAuth provider's: clients (name, redirect URLs, encrypted secret, the Owner who registered it, revoked as `disabled`), hashed tokens with their resource, operator and sign-in, each person's consent, the `<api>/mcp` resource |
| `webhook_endpoints` (v0.7) | URL, event names, signing secret, status |
| `webhook_deliveries` (v0.7) | Endpoint, event, attempts, response status, times |
| `connections` (v0.7) | The other app, its OAuth client, allowed actions and resources, webhook subscriptions |

**Secrets** (OAuth client secrets, webhook signing secrets, connection credentials) are encrypted at rest with a key from the environment. API keys and the OAuth tokens BuffCore issues are stored hashed. Tables are in [DATA_MODEL.md](DATA_MODEL.md).

## Admin screens

| Screen | Release | Shows and does |
|---|---|---|
| Admin › API keys | v0.6 | Make API keys and gateway keys (shown once, with an expiry) and revoke them; register MCP clients ([ADMIN_SHELL.md](ADMIN_SHELL.md#admin-v01)) |
| Admin › Connections | v0.7 | Connected apps, what each may use, last activity; connect and disconnect |
| Admin › Webhooks | v0.7 | Endpoints, their events and recent deliveries |

Creating credentials and connecting apps are security and access changes: always human, and audited.

## Releases

| Release | Stage | Delivers |
|---|---|---|
| v0.1 | Beta | REST conventions, the OpenAPI document, request IDs; `ape mcp` |
| v0.5 | Beta | The incoming-webhook helper (Resend delivery events) |
| v0.6 | Beta | API keys (and gateway keys, with `ai-gateway`), OAuth 2.1 for MCP clients, the app's MCP server, Admin › API keys; actions through MCP and machine credentials, behind the autonomy dials |
| When needed | Beta | MCP as a client, when an agent needs an outside server (none before Launch) |
| v0.7 | Launch | Outgoing webhooks, connected apps, Admin › Connections and Webhooks |
| Later | Scale | "Sign in with ‹app›", a developer portal, third-party OAuth apps |
