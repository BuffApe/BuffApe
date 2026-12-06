# Identity and access

Who can act in a BuffCore product, how they prove it, what they may do, and how it is recorded. Products set labels, profile rules, roles and policy values . Tables are in [DATA_MODEL.md](DATA_MODEL.md).

| Module | Release |
|---|---|
| `identity`: members (Better Auth), accounts, operators with 2FA, roles, sessions, invite codes | v0.1 |
| `identity`: self sign-up with a bot check, Sign in with Apple, Google and GitHub, leaked passwords refused or told (a product setting), wrong passwords pausing password sign-in | E2 |
| `identity`: rights in an account (roles as sets of action keys, single rights on a part) | W9 |
| `identity`: invitations into an account, with a role or rights on one part ([below](#account-invitations-br47)) | BR47 |
| `identity` Launch: passkeys, account recovery codes, small-team roles | v0.7 |
| `audit`: operator writes and named sensitive reads | v0.1 |
| `profiles`: managed profiles, settings, test profiles | v0.2 |
| `connect`: API keys for scripts, OAuth 2.1 for MCP clients | v0.6; connected apps v0.7 |
| `devices` (grants, pairing codes, profile gate, revocation) and `consent` | v0.5 |
| `orgs`: organizations, school sign-in (SSO), rosters | Scale |

## Identities

| Identity | Who | Credentials |
|---|---|---|
| **Member** | An adult who uses the product, in one or more accounts (a tutoring app: parents and guardians) | Email and password (the email confirmed with a code), or an emailed code alone, as the product chooses; Apple and Google while the Owner has them on; a passkey beside them while the product offers one ([below](#members-passkeys)) |
| **Operator** | The product's staff | Email and password, **plus mandatory 2FA** (TOTP), or a passkey ([below](#operators-passkeys)) |
| **Managed profile** | A person without credentials, in one account (a tutoring app: a child, labeled Learner) | **None.** Acts only through a device a member authorized |
| **Device** | A phone, tablet or browser, in member or profile mode | A device grant: a revocable secret in secure storage |
| **Machine client** (v0.6) | A script or a server | An API key, limited to roles that are a subset of its operator's; from v0.7 an OAuth 2.1 client with client credentials (connected apps). A gateway key (with `ai-gateway`) has no roles and reaches only the AI gateway |

Products configure managed profiles: label, fields and rules (a tutoring app: learners never get credentials). **AI agents are not identities:** they act only through actions, within the autonomy dials ([AUTOMATION.md](AUTOMATION.md)), and are audited as `agent`. **MCP clients are not identities either:** an operator's AI assistant (e.g. Claude, ChatGPT, an IDE) acts for that signed-in operator (see [Machine and MCP access](#machine-and-mcp-access)).

**Each person has a language.** Every member and managed profile has a `locale` (e.g. `es-US`), taken first from the device or browser and changeable in settings (`PATCH /v1/me`, with the name; every sign-in of theirs follows from its next request, without signing in again); an account holds a default for new profiles. Fallback: `es-US` → `es` → `en`. Messages, content and AI output follow it ([LOCALIZATION.md](LOCALIZATION.md)).

## Actors

Who acts on a request (`ctx.actor`), kept on audit rows, events and AI calls. The kernel knows five kinds, in three families: people (`member`), staff (`operator`), and machines (`client` for an API key, `agent`, `system`) (F2.5, the kernel contract §8).

- **A package adds its own kind** through identity's `actorKinds` registry: `contributes: [actorKinds.add({ kiosk: { description, header?, rulesAs?, subject? } })]` (`@buffcore/modules/identity`). `devices` adds `device` and `profile` ([below](#devices-in-profile-mode)), and `connect` adds `machine` with `machine-keys` on, signed in with a key an account holds for one of its parts ([CONNECT.md](CONNECT.md#machine-keys-v07)). A kind's `header` carries its credential: it's redacted in logs like cookies, whichever package adds it, and named in letters, digits and dashes.
- **An added kind is closed.** It reaches public routes and routes that name it in `actors` (`actors: ['device', 'profile']`), never a route with `roles` (403 otherwise). A route that also says `actorsOnly: true` is theirs alone: every kind not in its `actors` is refused there, the kernel's too (an operator, the Owner, a member, a machine door, an agent, a preview), and `can` answers no for them (HS1's host routes). It never carries `accountIds`, `roles` or a door (`via`, `credentialId`, `needsTwoFactor`): the server refuses a request whose authenticator gave it one (500), so no member's or operator's check can pass it.
- **It may act for one account,** `actor.accountId`, which `callerAccountId(ctx)` returns; a kind that acts for none leaves it out (a device before a profile is picked).
- **Its own data is in `actor.claims`,** owned by the package that authenticated it. Other packages read it through that package (`deviceOf(actor)` from `@buffcore/modules/devices`) or a hook point it answers (notifications' `callerDevice`), never the claims themselves.
- **Its credential header** (`header`), if any, wins over a session cookie: `identity` steps aside for a request that carries it.
- **It is a machine unless its package says it is a person** (W20). By default (`rulesAs: 'machines'`) rules read its calls as a machine's ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)): a call to an action waits for a person unless a rule lets `machines` run it, an always-human action always waits, its writes are audited, and without the `rules` package its action calls are refused. A kind that is a person using the product through it says `rulesAs: 'people'` and is read as a member is: `devices`' `device` and `profile` do; `connect`'s `machine` says nothing. A kind no package registered is a machine. Approving its held call asks its package whether it is still there (the rules package's `requesterLive`, answered for the kinds it adds; a kind nobody answers for is gone, `409 requester_gone`). `subject` names the privacy subject type its `id` is (`profile` says `subject: 'profile'`): its held call is then that subject's and goes when it is deleted, as well as with its account; any other kind's goes with its account only.

### Acting account

A member session can send `X-Account-Id` with one account UUID. The server checks `accountIds`, the memberships with an account role. A malformed, repeated or unlisted value gets the same `403 forbidden` (`core.errors.forbidden`), including an account where the member holds only single rights. These refusals count toward the global request limit. The server uses the first account, primary first, when the header is absent. The membership read does not load account deletion state. The rights check for a non-default account requires a live account.

`callerAccountId(ctx)` reads the selected or default account. An implicit account route requires the member to hold the route's key on the selected account when it differs from their current default. The same rule applies in the account bound to a member key or MCP grant. An account's Owner and a member alone in an account hold every right. Define grants for other roles in `accountRoles`. Public and [person routes](CONNECT.md#one-action-four-doors) skip the implicit check. For a whole-account route, `can(ctx, key)` checks rights there, including for a member with only one account. A route with `:accountId` ignores the header entirely and checks the path account. A route on a part checks the right on that part. Approvals and events attribute part actions to the acting account. Jobs, approvals and tickets can carry stored memberships, and approvals recheck membership before running.

Audit rows record a known path account or, when the path names none, a validated selection. This applies to audited refusals too. Explicit entries can name the account in the object reference or in their detail. The server skips automatic audit rows for `400` responses.

An operator session that sends the header on a route without `:accountId` receives `403 forbidden`. Added actor kinds and machine credentials ignore the header and keep their credential's scope.

Use `createClient({ baseUrl, accountId })` in the SDK, or `useAccountSwitch()` with `useMe().accounts` in the signed-in app. The SDK sends the header on private member calls to the API origin and refuses redirects on requests carrying it. `setAccountId(id)` returns `false` if the selection is unavailable and accepts `undefined` to restore the default. Refreshing memberships clears a selection that is no longer available. Screens read `useAccountId()` and make calls through `useShell().api`.

## Sessions and sign-in
 Set in the product's `buffcore.config.ts`:

```ts
signIn: {
  methods: ['password', 'email-code'],                               // default ['password']
  sessions: { members: 'until-sign-out', operators: { hours: 12 } }, // the defaults
  leakedPasswords: 'refuse',                                         // or 'warn', 'off'
  operators: { passkeys: 'offer' },                                  // or 'require'
  members: { passkeys: 'off' },                                      // or 'offer'
  newDevice: 'off',                                                  // or 'confirm' (members)
},
```

- **Members and operators prove who they are with a session:** an httpOnly, SameSite=Strict cookie on the web; a bearer token in `expo-secure-store` on native. Each request checks it through a Redis cache. Sessions can be listed and revoked.
- **Length, per kind:** `'until-sign-out'` (renewed at most daily while it's used; a session unused for 400 days ends, the longest browsers keep a cookie) or a fixed `{ hours }` or `{ days }` from sign-in (a tutoring app: everyone until they sign out).
- **Methods for members:** `password`, `email-code` (a 6-digit code by email, valid 10 minutes), or both; at least one. Operators always sign in with their password and authenticator app; a code alone never signs in an operator. A forgotten password is reset with an emailed code ([Flows](#flows)).
- **Sign-up by emailed code:** with `email-code` listed, `POST /v1/sign-up` may leave out the password (with `email-code` alone it must: `password_off`; without `email-code` it can't: `password_needed`). It answers `next: 'sign-in-code'` after the same work for every address (the details wait in Redis under a random ID for an hour; one `identity.code_sign_up` job carries the ID), so its timing says nothing. The job makes the member and their account with no password and emails a sign-in code; signing in with it (`/v1/auth/sign-in/email-otp`) confirms the address. A known address, or one a parallel sign-up made first, gets a code that signs in to its own account, and nothing is made. The details are deleted once the code is sent, so a failed run is retried; a job that runs more than an hour late finds none and is dropped, with a warning in the log (the person signs up again). Where `password` is listed too, such a member sets one later with a reset code.
- **Without `password` listed,** a member's right password gives no session (it answers as a wrong one, `INVALID_EMAIL_OR_PASSWORD`), their reset answers as a wrong code (`INVALID_OTP`) and no reset code is sent to them. Operators keep their password and authenticator app.
- **Emailed codes never say whether an address has an account** (sign-in, address checks and resets alike): each code email goes out after the answer, so every address gets the same answer as fast; on every path that takes a code, a code refused for any reason (wrong, out of its three tries, too old) answers `INVALID_OTP`. An operator is told to use their password (`USE_PASSWORD`) only once their code is right.
- **Managed profiles (v0.5)** act through a device in profile mode, which proves itself with a grant ([below](#devices-in-profile-mode)).
- **A recent sign-in** (e.g. to change a PIN, or to delete an account) is checked with `signedInWithin(ctx, minutes)` from `@buffcore/modules/identity`: it reads the session's sign-in time, which renewing an "until sign-out" session never moves. A route that needs one refuses with `sign_in_again` (403), and the app asks the person to sign in again.
- **Roles are read on each request,** so removing one takes effect at once.
- **Request context (v0.1):** every request carries a request ID, the actor and the locale (the person's stored `locale`; for anonymous requests, the client's language). Jobs, logs and AI calls inherit it.
- **Real-time sessions open with a single-use ticket** in Redis, never a token in the URL (a tutoring app: 60 seconds). See [REALTIME.md](REALTIME.md).

## Flows

- **Sign up** (E2), open to anyone, with no invite code: `POST /v1/sign-up` (`name`, `email`, `password`, `locale`, `check`), or Apple or Google. Each person gets their own account, as its owner, whichever way they came.
  - **A bot check first:** Cloudflare Turnstile, behind identity's `BotCheck`. The app shows its widget only when it needs a tap and sends its answer as `check`; the server asks Cloudflare once and refuses a missing or failed answer (`bot_check_failed`) before anything is made. Keys: `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`; development uses Cloudflare's published test keys while they are unset; production refuses to start without them (the production check, naming them); staging and tests may run without, and then there is no check.
  - **The email is checked with a code, sent by email,** so a server (staging too) needs an email service turned on first: Resend or SMTP, in Admin › Services, by the first Owner ([ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)); until then no code is sent ("No email service is on") and nobody can finish signing up. Development shows the emails at `/dev/emails` on the API. The person then signs in with their password and sees the product's first screen (`createAppShell({ welcome })`; the shell's "Account ready" when it gives none).
  - **An address that already has an account** gets the same answer and screens, and an email saying to sign in or reset the password; nothing is made.
  - **A new password found in known leaks** meets the product's `signIn.leakedPasswords`, for members and operators, on sign-up, a reset and a change alike. `'refuse'` (the default): the server refuses it (`password_leaked`; `PASSWORD_LEAKED` on a reset or a change), for every address alike. `'warn'`: it is taken, and the screen says it has shown up in leaks. `'off'`: nothing is checked. `GET /v1/sign-in/options` says which (`leakedPasswords`). The source is Have I Been Pwned's range API, behind identity's `LeakCheck`, by k-anonymity (the first 5 characters of the password's SHA-1 leave, padded).
  - **Told as it's typed:** the app's sign-up and reset and the console's reset check a new password once it is the shortest length and typing pauses (400 ms), and say it in the line under the field in place of the length: `'refuse'` as an error, the button off until another is typed; `'warn'` as plain help. An answer counts only for the password still typed. A screen checks a new password with `isPasswordLeaked(client, password)` (`@buffcore/sdk`), which sends only the first 5 characters of its SHA-1 to the public `GET /v1/sign-in/leaks/:prefix` (5 hex characters; 60 reads in 10 minutes per address) and matches the rest on the device. The route answers `{ suffixes }`, the other 35 characters, uppercase, of each leaked hash in that range; `[]` with the mode `'off'`, without asking anyone.
  - **Fails open, by choice:** while the range can't be read, nothing is found and the outage is logged, so an outage never stops a sign-up, and the helper answers false on any failure.
  - Not built yet: recording the sign-up source, a referral code, and the acceptance of the terms and privacy policy ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md)).
- **Sign in with Apple and Google** (E2): services in Admin › Services' sign-in channel (Apple: Services ID, Team ID, Key ID and the .p8 key; Google: the web client's ID and secret), each tested by trading a made-up code. Google is offered only beside Apple: it turns on only while Apple is on, and Apple can't be turned off while Google is (`needs`). The app opens `GET /v1/sign-in/<provider>/start?to=<the web app, or <product>://?challenge=…>` in the browser; the provider comes back to `<API>/v1/auth/callback/<provider>` (register it with Apple and Google), which signs the person in or up and sends the browser back: the web holding the session cookie, a phone with a one-time code (`?signin=`) it trades once, within two minutes, for its token (`POST /v1/sign-in/finish`, `{ code, verifier }`). The code is bound to the app that started (PKCE, RFC 7636, S256): the app keeps a random verifier in memory and starts with `challenge = base64url(sha256(verifier))`, a phone's start without one is refused, and only that verifier redeems the code; a wrong or missing one spends it. Another app that registers the same link can catch the return, but not use it. A failure comes back as `?error=`. Only the provider's ID token is kept. An existing member is linked by a verified email; an unverified one is not. `GET /v1/sign-in/options` says which providers are on and names the bot check.
- **Sign in with GitHub** (an outside provider, OS1): on while the product lists `'github'` in `signIn.methods` and the Owner turns on the `github` service in Admin › Services (an OAuth app's or GitHub App's client ID and secret; optional `scopes` beside `read:user user:email`, e.g. `repo`; tested by trading a made-up code). It starts and comes back like Apple's and Google's (`GET /v1/sign-in/github/start`, `<API>/v1/auth/callback/github`, the phone's one-time code), with state and PKCE (S256) on GitHub's side too; `GET /v1/sign-in/options` lists it in `outside`. The app's provider buttons don't show it yet (a design gap).
  - **The seam:** an outside identity is the provider and its subject id (GitHub's user id), linked to one person in the sign-in library's accounts. A provider is an `OutsideProviderDef` (its hosts, scopes and the profile fields it reads), added with `outsideProviders.add({ '<key>.<id>': def })` from `@buffcore/modules/identity`; identity adds GitHub. Its calls go through the server's outbound HTTP, refused before sending to any host it didn't declare.
  - **Linking:** the first sign-in makes the person and their account; later ones find them. A signed-in person links one (`POST /v1/auth/link-social`, `{ provider, callbackURL }`) only within 10 minutes of signing in (`SIGN_IN_AGAIN`), whatever its address; an identity linked to someone else is refused (`account_already_linked_to_different_user`). An outside sign-in is never joined to an existing person by a matching email, verified or not, whatever ways in they have (an emailed-code person with no sign-in rows included): it is refused, and the person signs in their usual way and links it. One identity per provider (`ALREADY_LINKED`). A GitHub account with no confirmed primary email comes back with `?error=outside_email_unverified` (`identity.errors.outsideEmailUnverified`).
  - **Never staff:** an active operator never gets a session from Apple, Google or an outside provider's callback (`USE_PASSWORD`, as for an emailed code), never has one linked to them (implicitly or through `/link-social`), so two-step sign-in is never skipped. Adding an operator, or turning one back on, ends all of that person's sessions, so a session made by a code or a provider never becomes an operator's. Staff reach the app as members only with a separate member address; the app shows `?error=USE_PASSWORD` as its general sign-in failure (a design gap).
  - **Its token** is sealed (AES-256-GCM, `APE_ENCRYPTION_KEY`) before it is written, so the database, backups and exports never hold it in the clear; it is never sent to a client (the sign-in library's `/get-access-token`, `/refresh-token`, `/account-info` and `/unlink-account` are closed), logged or audited. Server code gets it for the signed-in person with `await outsideToken(ctx, 'github')` from `@buffcore/modules/identity`: audited as `identity.outside_token` (ok or denied, never the value), renewed with its refresh token a minute before it expires when the provider issued one, and refused (`outside_not_connected`, 409) for anyone else, through a machine door, in a flow, a job or an approved call run later (the person isn't there to use their account), or once disconnected. Renewal takes a lock per identity (30 s, longer than an outbound call; released only by its holder), so concurrent calls renew once and the others read its result. Every call to the provider refuses a redirect (`redirect: 'error'`), so credentials stay at its declared hosts.
  - **Disconnecting:** a person removes their own (`DELETE /v1/me/identities/:provider`); the Owner lists a person's (`GET /v1/admin/users/:userId/identities`, an audited read: provider, subject id, scopes, when linked) and unlinks one (`DELETE /v1/admin/users/:userId/identities/:provider`). Each revokes the grant with the provider where it allows (a refusal there is logged without the token and the unlink goes on) and deletes it here; never the person's last way in (`last_sign_in`, 409): a password, another provider that is on now, an operator's passkey, or an emailed code (the product offers it, the address is confirmed, not staff) counts. The console's person page doesn't show them yet (a design gap). A privacy export lists them (`identity/outside-identities.json`, never a token); deleting the account deletes them.
- **Wrong passwords pause password sign-in:** five for an address within 15 minutes pause it for that address for 15 minutes (429 `PASSWORD_LOCKED`, with the minutes left), any address alike, one with no account too. A right password clears the count; a reset ends the pause at once. Kept by a hash of the address.
- **Reset a password** (v0.6), members and operators alike. The person gives their address at `POST /v1/auth/email-otp/request-password-reset` (`email`) and gets a 6-digit code by email, in their language; `POST /v1/auth/email-otp/reset-password` (`email`, `otp`, `password`) sets the new password with it. A code works once, within 10 minutes and three tries, and a new one replaces the last. An address gets three codes an hour, whether or not it has an account: the fourth asking is refused (429 `TOO_MANY_CODES`).
  - **A reset ends every session of that person** and signs nobody in. An operator still signs in with the authenticator app afterwards: a reset never touches two-step sign-in.
  - **There is one way:** no reset link, and a reset code is taken nowhere else.
  - **Offered from both sign-ins:** "Forgot your password?" in the app's sign-in and in the admin console's, each carrying the person through the code and the new password, then back to sign-in.
  - **A changed password is emailed to the person,** after a reset or a change while signed in (`POST /v1/auth/change-password`), in their language, saying what to do if it wasn't them, so a takeover is noticed.
- **Add a managed profile.** The product decides the fields (a tutoring app: first name or nickname, grade and state; school optional). Product modules set up their own rows through profiles' `onProfileCreated` hook point, in the same transaction ([MODULES.md](MODULES.md#hook-points-by-owner)).
- **Consent before profile data.** A product can require a consent kind (a tutoring app: verifiable parental consent under COPPA). The flow stops after adding the profile until a valid record exists ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#consent)).
- **Device setup,** two ways, and either way the device gets a grant ([below](#devices-in-profile-mode)): a member turns **this device** into profile mode, after setting the account's profile gate (a PIN) if it has none; or **another device** enters a pairing code the member's app shows, after the person picks the profile entry (a tutoring app: "I'm a student"). The PIN's length, tries and wait, and the code's length and minutes, are product policy (a tutoring app: a 4-digit parent PIN; a 6-digit family code, valid 10 minutes).
- **On the device,** the person picks their profile (no password); a button opens the gate (a tutoring app: "Grown-ups"). **Removing a device** fails its next request.
- **Account recovery (v0.7).** Self-service through email and recovery codes. A recovery done by support is an access change, so a person always decides it.

## Preview actors

The admin console's embedded app ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#preview-drafts-in-the-real-app)) does not sign in. It acts as a preview (v0.2):

- **The `x-ape-preview` header wins over a session cookie:** a request that carries it is the preview's, and `identity` steps aside.
- **It acts as the operator's own user with no accounts:** `GET /v1/me` lists none. The actor carries the content set whose drafts it shows and the subject it shows (`preview: { setId?, subject? }`, a test profile `{ type: 'profile', id }`), and `GET /v1/me` returns them as `preview: { setId?, profile? }`: the subject read on each call through identity's `previewSubject`, which `profiles` answers, so only a test profile that still exists. Outside a preview there is no `preview` field.
- **It reads, and writes only where a route opts in:** every admin route is refused (403), and so is every write whose route doesn't say `preview: true` (v0.3). A route that says so keeps the preview to its test profile (`ctx.actor.preview`), and has no operator roles to check: the token carries none. The live session's routes opt in: a product's start route that calls `startSession`, and `renewTicket`, which give a preview only previews of its own test profile ([REALTIME.md](REALTIME.md#preview-sessions)).

## Devices in profile mode

The `devices` feature (v0.5). Policy values are the product's: `devices: { pairing: { digits, minutes }, gate: { digits, tries, waitSeconds }, freshSignInMinutes? }`.

- **A grant** is a random secret, stored hashed (SHA-256) on the device's `devices` row with the account's profiles it may act as; only devices in profile mode have a row. The app sends it in `x-ape-device` (never logged) and the picked profile in `x-ape-profile`. The server finds the grant through a Redis cache (5 minutes; every change clears its entry), and checks the device, its account and the picked profile in the database on each request, so removing the device, taking a profile off it, or deleting the account or the profile stops it at once.
- **The device header wins over a session cookie,** as the preview header does: `identity` steps aside, so a device in profile mode never acts as the member whose session is stored on it. An unknown grant is refused (`device_unknown`, 401), never taken as anonymous, so the app goes back to its welcome screen.
- **Two actor kinds `devices` adds, closed by default** ([actors](#actors)). Before a profile is picked the actor is the `device` (`id` the device; it acts for no account); after, the `profile` (`id` the profile, `accountId` the device's account, the profile's `locale`). The device's ID, its account and its grant's profiles are their `claims`, read with `deviceOf(actor)`. Neither carries `accountIds`, so every member check refuses them, and they reach only routes whose `actors` name them (403 otherwise). A profile its grant doesn't name, or that is deleted, is refused (`profile_not_on_device`, 403).
- **Setting one up:** a signed-in member turns their own device into profile mode (`POST /v1/accounts/:accountId/devices`, no code), or makes a pairing code (`POST /v1/accounts/:accountId/devices/pairing-code`) that another device enters at `POST /v1/devices/pair`. A code is random digits of the product's length, works once for the product's minutes, and is kept only in Redis, keyed with the server's secret; an account has one live code, so a new one replaces the last. The pair route takes 10 tries per 15 minutes from one IP address.
- **Consent first:** a profile that lacks a consent the product requires (consent's `consentMissing` hook point, so `devices` works without `consent`) can't be granted, paired or picked (`consent_required`, 403), and leaves the picker, `GET /v1/device`.
- **The gate:** one PIN per account, of the product's `gate.digits`, which profile mode needs first (`pin_required`, 409, when a member turns on this device or makes a pairing code without one). A member sets or changes it at `PUT /v1/accounts/:accountId/pin` after a sign-in within `freshSignInMinutes` (default 10; `sign_in_again` otherwise), and every member of the account is emailed that it changed, in their own language; `GET` on the same path says whether it is set. It is stored as a scrypt hash keyed with the server's secret, never in clear. A product's seed (development and staging, never production) sets it with `seedPin(em, app, accountId, pin)` from `@buffcore/modules/devices`: the same checks and storage, without the fresh sign-in or the email. A device checks it at `POST /v1/device/gate`, or at `POST /v1/device/leave`, which then removes the device. Wrong PINs count per account, across its devices (`pin_wrong`, 403, with `triesLeft`); the product's `gate.tries` wrong in a row shut the gate on every device for `gate.waitSeconds` (`gate_locked`, 429, with `seconds`), even to the right PIN; a right PIN, or a new one, starts the count again. Opening the gate signs nobody in: on the member's own device the app returns to the session already stored there; on a paired device it offers to sign in or to remove the device (leave). The PIN works everywhere and needs the network; unlocking with Face ID or a fingerprint waits for the first native build.
- **The screens** are the app shell's devices views (`app-shell/src/devices`): welcome, enter a code, show a code, this device, the picker with the gate (wrong with the tries left, locked with its wait), the gate's choices on a paired device (sign in, or remove it after asking) and setting the PIN (changing it asks for a fresh sign-in first). The product names the gate by overriding `shell.devices.gate.button` and `shell.devices.gate.title` in its catalogs; BuffCore's default is "Members".
- **In the app,** `createAppShell({ devices })` takes the same values as the server (it reads the digits) and turns the modes on:
  - **The grant** is kept in the secure store on native and in the browser's storage on the web, so profile mode survives a restart (on the web, the browser's other tabs follow); a grant that can't be kept is refused (the device is removed again). The profile picked stays in memory: a restart opens on the picker.
  - **Headers by mode:** while the device holds a grant, every call carries `x-ape-device` (and `x-ape-profile` once a profile is picked) and never the member's session: no bearer token, no cookie (`credentials: 'omit'`). Nothing is sent before the stored grant is read. Every change of who acts empties the query cache.
  - **Who sees what:** a device nobody is signed in to opens on welcome (sign in, or enter a code); one in profile mode on the picker, then the product's app as the profile picked, in the profile's language. `useShell().mode` is `member` or `profile`; `useProfile()` gives the profile picked (`id`, `displayName`, `locale`), and `useMe()` works only for members. `SettingsScreen` works in both: in profile mode it names the profile, keeps a language choice on this device only, and signs out to the picker. `useShell().switchProfile()` goes back to the picker, as `signOut()` does in profile mode, never touching the member. A member sets up a device at `SetUpDeviceScreen` (this device, or a code for another; the PIN first when there is none) and changes the PIN at `ChangePinScreen`; when the server asks for a fresh sign-in, the member signs in again and the PIN chosen is saved.
  - **The gate** on the member's own device leaves (`POST /v1/device/leave`) and the member's session is back; on a paired device it opens (`POST /v1/device/gate`) on sign in (the device leaves, then sign-in) or remove (asks first, then leaves).
  - **Refusals:** `device_unknown` first reads the stored grant, staying in profile mode meanwhile (calls carry the grant, never the member). If the store holds something else, another tab of this browser left profile mode or changed it first (the server removes a device before it answers a leave), so this one follows the store, as a restart would. If it still holds this grant, the device was removed: it is dropped and a paired device goes back to welcome. If it was the member's own device, the session stored there is ended (sign-out, the token dropped) and checked gone before the device asks for a fresh sign-in; until then the app stays closed, across restarts. `profile_not_on_device` and `consent_required` go back to the picker. `profile_paused` (v0.6) shows the paused notice (`PausedView`: who can turn it back on, then "Choose another profile" opens the picker); the product overrides its words (`shell.notices.paused.*`) in its catalog.
- **Known limit** (accepted): on the member's own browser, profile mode leaves the member's httpOnly session cookie in place (the app sends the grant instead), so someone who deletes the stored grant with the browser's developer tools gets the member back. Native apps keep the token in the secure store.
- **A paused profile (v0.6):** the Owner pauses a profile in People (`POST /v1/admin/profiles/:profileId/pause`; `resume` undoes it). Until it is resumed, every request acting as it is refused (`profile_paused`, 403), checked in the database with the grant, so it takes effect at once, and no new live session starts for it (`startSession` refuses it, whoever names it). The device itself, the account's other profiles and an open live socket (until it next reconnects) go on; nothing is deleted. `profiles.paused_at` holds since when; pausing a paused profile keeps it.
- **Members list, rename and change the profiles of their account's devices, and remove them;** the Owner lists and removes them from People (audited). Removing a device deletes its row and its cache entry: its next request fails. Its live-session tickets die within the product's `ticketSeconds`; an open live socket runs until it next reconnects. A profile starts live sessions only for itself, and a device with no profile picked starts none ([REALTIME.md](REALTIME.md)).

## Operator access

Every admin screen and route declares the roles that may use it. Out-of-role actions show disabled, with the reason. These are the product's roles, for its staff; what a customer's people may do in their own account is [rights](#rights-in-an-account-w9). An operator's role is the set of action keys whose routes name it in `roles`; Owner holds them all.

| Role | Can |
|---|---|
| **Owner** (core) | Everything, including operators, roles, kill switches, environment and the audit log |
| **Product roles** | The core and product screens and actions the product's configuration grants (a tutoring app: e.g. Support, Curriculum) |

- **Beta:** the product's creator is the Owner. **Launch (v0.7):** small-team roles; the Owner invites operators and assigns a few roles.
- **2FA is mandatory.** Sessions last 12 hours unless the product sets another length; the Owner can list and sign out any of them.
- **No two-person rule.** Later: a second approver for chosen actions, when there is a team.

## Operators' passkeys

Better Auth's passkey plugin in `identity` (`passkeys.ts`), for operators, and for members while offered ([below](#members-passkeys)). The relying party is the console's host (`APE_ADMIN_URL`); the table is `auth_passkeys` (the library's fields, and when each last signed someone in).

- **Adding one:** from "Your sign-in" in the operator menu, only once two-step sign-in is on (its backup codes are the way back), named in 1 to 60 characters. Two-step sign-in can't be turned off while a passkey is held.
- **Signing in with one counts as two-step sign-in:** the person confirms on the device (a PIN, a fingerprint), and the console opens. An operator's passkey is used only at the console's origin.
- **Removing one:** `DELETE /v1/admin/me/passkeys/:passkeyId`, the operator's own only. Adding, removing and an Owner's reset each write one audit row naming the operator and the passkey's name, never a key.
- **`offer`** (the default): "Sign in with a passkey" beside the password, which leads.
- **`require`:** a product sets `signIn: { operators: { passkeys: 'require' } }` in `buffcore.config.ts` (a console switch comes when an Owner asks). The sign-in page shows the passkey alone. An operator with none signs in with password and two-step sign-in, then sees only "Add a passkey to continue" until they add one: `GET /v1/me` says `passkeyNeeded: true`, and every admin route answers `two_factor_required` meanwhile (`GET /v1/admin/me/sign-in` still answers). An operator who has one finishes the password route only with a backup code (a lost passkey), then adds a new one the same way. The last passkey can't be removed (`last_passkey`).
- **An Owner's reset** (`require` only): `POST /v1/admin/operators/:operatorId/reset-sign-in` removes another operator's passkeys and two-step sign-in and ends their sessions; they set both up again at their next sign-in. Never one's own (`own_sign_in`). A sole Owner who loses everything uses `ape owner add` on the server.

## Members' passkeys

`signIn: { members: { passkeys: 'offer' } }` (default `'off'`) gives members operators' passkey path and rules, beside every other way in, never in their place (no `require`: a member who loses every passkey signs in another way).

- **Adding one:** only while signed in, at the app (`APE_APP_URL`), confirmed on the device, named in 1 to 60 characters. With `'off'`, adding one is refused (`PASSKEYS_ARE_FOR_STAFF`) and one written anyway signs nobody in.
- **Signing in with one** gives a session as a password does. A member's passkey works only at the app's origin, and the relying party stays the console's host, so the app's host must be that host or one under it.
- **"Your sign-in":** `GET /v1/me/sign-in` lists the member's passkeys (name, added, last used) and the product's choice, and their devices ([below](#a-members-new-device)); `DELETE /v1/me/passkeys/:passkeyId` removes one of their own. Staff keep theirs in the console (`/v1/admin/me/*`) and get 403 here. Adding and removing one each write one audit row as the member (`actor_kind` and `object_type` `member`), naming the passkey.
- **The API warns at start** (in the product's first language) when members' passkeys are offered and the app's host is neither the console's host nor under it.

## A member's new device

`signIn: { newDevice: 'confirm' }` (default `'off'`, members only) has a member confirm once each device they sign in on with a password.

- **A device** is a random ID the server makes (32 bytes): in an httpOnly, SameSite=Strict cookie on the web (`__Host-` and Secure in production, so no sibling host can set it), renewed for 400 days at each sign-in; on a phone, in secure storage, where the SDK sends it in `x-ape-sign-in-device` (`new` before it has one) and keeps the one the server answers (`createClient({ signInDevice })`, refused where `document` exists). A sent ID is kept only when it is already this member's own device; any other (one the client chose, another member's) is replaced by a new one at the sign-in that confirms, so nobody can plant their device in a member's browser. A browser two members share confirms again when the other signs in. Identity keeps only its hash per member (`sign_in_devices`), with its browser and system (from the User-Agent, names only) and when it was first and last seen. Each session is bound to its device (`auth_sessions.device_id`).
- **Every sign-in but a password's confirms its own device:** an emailed code, a passkey, Apple or Google. A phone's Apple or Google sign-in happens in the system browser, so it confirms that browser, not the app: the app's first password sign-in is confirmed once.
- **A password sign-in from a device the member hasn't confirmed** (no device, an ID the server didn't make, another member's device) answers 403 `confirm_device` with no session, and `details: { token, ways, minutes }`; the member is emailed a 6-digit code at once, which also tells them someone has their password. `POST /v1/auth/sign-in/confirm-device { token, code }` gives the session on the device that sends it. The code works 10 minutes, three tries and once, like every emailed code; a wrong, expired, used or out-of-tries code answers `INVALID_OTP`. With members' passkeys offered, `ways` has `passkey` too: signing in with a passkey confirms the device. A member with two-step sign-in is asked once their authenticator code is right too; a two-step "trusted device" sign-in from a known device is bound to it (removing the device ends it). The session keeps the sign-in's `rememberMe: false`. An address is emailed at most 5 new-device codes an hour; past that the answer is the same and only a passkey (or the next hour) confirms.
- **What the answer reveals:** only that the password is right, which a session said before; a wrong password answers `INVALID_EMAIL_OR_PASSWORD` as always, from any device, and the device is looked at only once the password is right, so nobody without the password can tell the two apart, by answer or by time. `ways` is the product's, not the member's.
- **The pause counts every way in:** a wrong, expired or used confirmation code, and a wrong sign-in code, count toward the address's pause with wrong passwords (five in 15 minutes), and the pause holds the confirmation step too. A code sign-in itself is never paused. A right password on a device still to confirm leaves the count as it is.
- **"Your sign-in":** `GET /v1/me/sign-in` lists the member's devices (`devices`, last seen first); `DELETE /v1/me/sign-in-devices/:deviceId` removes one of their own (404 for another's), signs its sessions out at once and writes an audit row; its next password sign-in is confirmed again.
- **Privacy:** an account's export has `identity/devices.json`; deletion removes its members' devices (and their passkeys); devices not seen for 400 days go with the daily retention.
- **Active operators are never asked** (they have two-step sign-in; a disabled operator is asked like any member), and with `'off'` nothing is kept and sign-in is as before.
- **Limits:** someone who already has the password can ask for new codes and guess them at the pause's rate (five a quarter hour, one in a million each, about 17% over a year of nonstop tries, each one emailing the member); it is no weaker than guessing sign-in codes. Sessions made before `confirm` was turned on, and a trusted two-step sign-in whose device cookie was cleared, have no device, so removing a device doesn't end them.

## Rights in an account (W9)

Who may do what inside one account (BuffApe's presets: Owner, Builder, Viewer).

- **A role is a set of action keys.** Owner holds every one and can't be changed. The product declares the other presets where it composes identity: `identity: { accountRoles: { builder: ['projects.start_change'], viewer: ['identity.list_rights'] } }` (the playground declares `viewer`). An account's owner changes a preset for that account only, or makes a role of the account's own; undoing the change gives the preset back.
- **A person holds a role on the whole account and single rights besides.** The role is their membership's (sign-up makes them `owner`); each single right is an action's key or a role's, on the whole account or on one part of it. A part is a subject `{ type, id }` (BuffApe's: a project). Its package says how to find its account through identity's `parts` registry, and may list an account's parts by name for the screen to offer: `contributes: [parts.add({ project: { description, accountOf: async (ctx, id) => accountId, list: async (ctx, accountId) => [{ id, title }] } })]` (the playground's notes are parts: `notes.delete_note` acts on one). Rights only add to a role, never take from it.
- **A person alone in an account holds every right.**
- **Checked at every door.** A route that acts on a part names the path parameter that holds it: `part: { type: 'project', param: 'projectId' }`, or `{ type: 'account', param: 'accountId' }` for the account itself. After the door rules and roles (`checkAccess`) and before the action's rule, the pipeline asks identity whether the caller holds the route's key there: in the console, the API, MCP and an agent's `runAction` alike. Otherwise `403 forbidden` with `{ right: '<key>' }`. A route without `part` follows the [acting account rule](#acting-account). `can(ctx, key, part?)` from `@buffcore/server` asks the same question ahead, for a screen or a service.
- **Whose rights.** A member's or an operator's own, through an MCP client too (it acts as its operator). An API key's are its operator's (`connect` answers identity's `actsFor`), and only on routes its roles and the door rules already let it reach. An operator's product roles give no right in an account: only being its member does. An agent holds none yet (later, one may hold a right for a person); the system holds every one. Read on every call, so a change takes effect at once.
- **Changing them** is four actions on the account itself, so the caller needs their right there (an Owner, or the person alone): `identity.list_rights` (`GET /v1/accounts/:accountId/rights`: the actions a right can give, by title; the roles in force; each member's role and rights, by user ID; to a person, never through a machine door, also each member's name and the account's parts by name), `identity.save_role` and `identity.remove_role` (`PUT` and `DELETE …/roles/:role`), and `identity.set_rights` (`PUT …/members/:userId/rights`: a person's role and single rights at once; an account keeps at least one Owner). Only the list is offered to machines and agents ([CONNECT.md](CONNECT.md#what-buffcore-offers-v06)); the three changes are a person's, in the console, like changing a rule or an operator.
- **What the app shows.** `GET /v1/me` lists grants in each account's `can` and `partRights`. Its optional `effectiveCan` reports the server's `can()` checks for declared BuffCore and product actions, including the default-account rule and operator roles. A handler that resolves its scope from other inputs can share its authorization check through `handle`'s `checkScope` option. In a signed-in screen, `const can = useCan()` reads these hints. `can(key)` checks the active account. For a project, use `can(key, { accountId, part: { type: 'project', id: projectId } })`. The app requests that part with `partType` and `partId` if it needs a fresh answer and returns false while it waits. Switching accounts refreshes the hints. The server checks every call and its inputs.
- **What the hint cannot know.** A hint answers whether the member holds the action's right for that account or part. A route can still refuse on the request itself: the role being granted, whose invitation or membership it touches, or a handler's own `check`. Screens keep handling a 403 from such a route. Call `useCan()` in the component that names the part, so that component waits for that part's answer.
- **The screen,** "Who can do what" (the playground's scenes `rights-*`), is in the console's rail after People, for whoever holds `identity.set_rights` in an account they're in (their primary one first). It shows the account's people (the signed-in one as "You"), each with a role and what else they can do, and its roles; a person's rights or a role's actions change in a sheet, and each change asks first, saying what will hold. Presets and areas are named from the catalogs (`admin.rights.roles.<role>`, `admin.rights.groups.<package>`); a role of the account's own by its key. The product's Owner sees it only for an account they're a member of.
- **Kept** on the account (`accounts.roles`: its changed and own roles) and on each membership (`account_members.rights`), so both go with the account or the person who leaves it ([DATA_MODEL.md](DATA_MODEL.md)).

## Account invitations (BR47)

Identity's `inviteMember(ctx, accountId, { email, role?, scope?: { part, rights }, expiresAt, link? })`
sends a one-time token through the product's email service (`@buffcore/emails`' `accountInvite`,
in the person's language, or the product's first for an address with no login), once the
invitation is written (so a slow email service never holds the account), with the product's
accept page when the product answers `inviteLink` (its URL plus `#<token>`). Its response includes
`emailSent`. On failure, identity reports a delivery error without the address or message and the
invitation stays pending. It works for at most 30 days.

A signed-in member can ask for `link: true` when inviting or resending. The response includes
the email's accept URL in `link` once. If the product has no accept page, the request returns
`invite_link_unavailable` before writing. Both routes skip idempotency replay, so a retry runs again
and issues a new token.
A role needs `identity.invite_member` on the account; a part-only invite needs it on that part.
Role keys in `scope.rights` give that role's actions only there. The inviter gives only actions
they hold where the invite gives them, and Owner only if they are one; `set_rights` follows the
same rule, and also takes nothing they don't hold: it changes a person holding no more than the
caller (an Owner only by an Owner), and the role of the person whose own account it is only by them
(`own_account`). `save_role` and `remove_role` lock the account in the write's transaction and
change a role only for someone holding every action it gives, before and after.
`acceptInvite(ctx, token)` requires the signed-in person's matching email, before expiry, and the
inviter still holding all of it. Sign-up is unchanged: a new person gets their
own primary account and then accepts into the invited one. Existing memberships are never
overwritten. A membership with only single rights has `role: ''`, meaning no account role: the
account is then not in their `accountIds` (only the rights checks see it), so they reach nothing
there beyond their rights, and hear nothing about the whole account: `accountMembers` and
`memberContacts` (replies about a profile, the PIN, privacy emails, a product's notices) leave them
out, and a call they asked for there no longer runs once they hold no role (`requester_gone`).
The server-side `memberContacts` contact read includes `userId` alongside the address and locale.
`accountMembers` returns the ID, role and primary flag without an email address.

The corresponding routes are `POST /v1/accounts/:accountId/invites`,
`POST …/invites/:inviteId/{resend,change,revoke}`, `POST /v1/account-invites/accept`, `POST …/leave`,
`DELETE …/members/:userId`, `POST …/parts/leave`, and `POST …/members/:userId/part-rights/remove`.
The inviter or an account Owner can run `resendInvite`, `changeInvite` or `revokeInvite` on a pending,
unexpired invite with `identity.revoke_invite` in its current scope. Resending keeps the invitation
and replaces the hash under the account lock. It renews expiry from now using `validity_ms`, the
original expiry minus creation time. Older rows derive it on their first resend, capped at 30 days.
The old token stops working as soon as the resend commits, even if acceptance started earlier.

`changeInvite(ctx, accountId, inviteId, { role?, scope? })` replaces the supplied fields, with `null`
to clear either. The resulting invite must still give a role or part rights. Under the account lock,
the new inviter needs `identity.invite_member` and must hold the resulting grant, including actual
ownership to give Owner. The changer becomes the inviter checked at acceptance. The token and
expiry stay the same.

`leaveAccount`, `removeMember`, `leavePart` and `removePartRights` handle departures. Removing a
member needs account ownership, and nobody removes a person from the account they
signed up with. The last Owner cannot leave or be removed. Part removal needs `identity.remove_part_rights` there; it refuses an account Owner
and a target holding any action there the caller does not hold. Leaving/removing a part drops
only explicit rights there, preserving inherited rights and other parts. If no role or rights remain
and the membership is not primary, it ends and the person can be invited again.

All functions check a person and their live membership. Access changes are closed to machine doors.
Scope is resolved in the functions, so controls use `holdsRight` for dynamic-scope actions. For
resend and change, check `identity.revoke_invite` in the pending invitation's current scope.
`inviteMember`, `resendInvite`, `changeInvite`, `revokeInvite`, `acceptInvite`,
`leaveAccount`, `removeMember`, `leavePart`, `removePartRights`, `setRights`, `saveRole`,
`removeRole` and `acceptPart` call `onMembershipChanged` in the write's transaction so products
can enqueue reactions. A notice carries the account ID and, where applicable, the invite ID,
member ID (`memberId` and `userId`) and part. `acceptPart` sends `remove_part_rights` for each
member whose explicit rights were cleared. A listener that throws rolls back the write.
`listAccountInvites(ctx, accountId, part?)` and `GET …/invites`
(`?partType=…&partId=…`) list pending, unexpired invites in a scope the caller may invite into;
part managers see only part-only invites there. The inviter's requested `link` is the only response
that carries a token. Audits, events and membership hooks carry neither the token nor its hash.
The `inviteLink` hook supplies the page before identity adds the token.
Invitations go 30 days after they are accepted, revoked or expire, and with a deleted person.

## Moving a part (BR48)

An account's Owner offers one part to an email with `offerPart(ctx, accountId, part,
{ email, expiresAt })`. Only an actual Owner may offer or revoke it; a part manager or
a single `owner` right cannot. The offer lasts at most 30 days, and a part has at most
one open offer. Its package must provide `parts`' optional
`moveTo(ctx, { id, toAccountId })`, otherwise `409 part_not_movable`.
An optional read-only `checkMove(ctx, id)` refuses individual parts before an offer
is made, and is repeated at acceptance; `moveTo` must enforce the same restrictions.

The offer response includes `emailSent`: failed delivery is reported, and the offer stays open and revocable.
The one-time token is random, hashed at rest, sent by email in the recipient's language,
and absent from responses, audits, hooks and logs. A product may answer `partOfferLink`
with its accept page; identity adds `#<token>` after the hook returns. Without a page,
the email still carries the token. `acceptPart(ctx, token, toAccountId)` requires the
signed-in person's matching email and actual ownership of a different destination
account. The offering person must still own the source account. Expired, revoked or
accepted offers are refused. `revokePartOffer(ctx, accountId, offerId)` ends an offer.

Acceptance locks both accounts in ID order and rechecks authority under those locks.
In one transaction it calls the part's `moveTo`, then each package's answer to
`onMovePart(ctx, { type, id, fromAccountId, toAccountId })`, clears every explicit right
on the part in the source account, revokes pending invitations naming it, and consumes
the offer. Each answer moves its own rows using `ctx.em`; a failure rolls everything
back, including the token. Source-account roles no longer apply because the part
resolves to the destination; its Owner holds it there. No source role or right is
copied. `onPartMoved` tells the product after rows and rights move, still in the
transaction: enqueue outside work rather than sending it there. Acceptance is audited
in both accounts, naming the part, both accounts and the person; offer and revoke are
audited in the source. Connect revokes the part's machine keys in that transaction.
Once it commits, each revoked key gets its own audit row naming the source account
and the move. A failed move leaves its keys live and writes no revocation rows.
The new account lists none of the source account's keys and makes its own. The
playground moves a member's note and its image upload's `accountId` together, using
uploads' `moveUpload(em, id, fromAccountId, toAccountId)`. A profile's note, a note
with a profile image, or a note whose image another note also uses cannot be offered
or moved (`409 part_not_movable`, with a localized reason). Eligibility is checked
again at acceptance, so a shared image leaves both notes and the upload in place.
A moved note's safety flags, events and audit rows stay in the old account as its history.

Routes: `POST /v1/accounts/:accountId/parts/:type/:id/offers`,
`POST /v1/accounts/:accountId/part-offers/:offerId/revoke`, and
`POST /v1/part-offers/accept` (`{ token, toAccountId }`). All three writes are closed to
machines, including their function forms. `GET /v1/accounts/:accountId/part-offers`
and `listPartOffers` list pending, unexpired offers with pagination and the account's
`identity.list_part_offers` right; this read alone is offered to MCP, without email,
token or hash. No console screens yet. Privacy exports offers without hashes; deletion
removes them with either account or a deleted sender/recipient, and retention removes
them 30 days after acceptance, revocation or expiry.

## Machine and MCP access

From v0.6, in the `connect` module ([CONNECT.md](CONNECT.md)). One action, four doors: the admin button, the REST API, an MCP tool and an AI agent call the same function, with the same role check, dial and audit.

- **API keys** (BuffCore's own table): an operator's, made by an Owner in Admin › API keys, with a subset of their roles; hashed at rest, shown once, expiring, revocable, rate-limited per key. A key carries only the roles its operator still holds, so disabling an operator stops their keys ([CONNECT.md](CONNECT.md#machine-credentials-v06)).
- **OAuth 2.1 for MCP clients** (with `mcp-server`; Better Auth's OAuth provider plugin): authorization code with PKCE for an operator's MCP client; client credentials for app-to-app come with connected apps (v0.7). An Owner registers every client; dynamic client registration stays off. The operator signs in on the console with password and authenticator and allows the client on its consent page: only an active operator with two-step sign-in, signed in within their session length, may. Tokens are bound to the app's MCP server and end with the sign-in that allowed them, the operator's access, or the client ([CONNECT.md](CONNECT.md#machine-credentials-v06)).
- **MCP clients act for the signed-in operator:** tools are limited to that operator's roles, and each action's autonomy dial decides whether it runs, becomes a draft or asks first in the inbox. `alwaysHuman` actions always ask first.
- **Audit:** calls are recorded under the operator (MCP) or the client (API key, app), naming the key or client used.
- **The host's key (HS1)**, for a product that runs on a machine its host manages. The product names one service and the fields of it the host may see in `buffcore.config.ts` (`hostSettings: { service: 'smtp', fields: ['host', 'port', 'security', 'user', 'password'] }`, with `automation` on), and the `host` package is composed only then. The host makes a random key of 32 bytes or more and keeps it; the product's settings hold only its SHA-256 (`APE_HOST_KEY_SHA256`; a key under 32 characters is refused, and so is the hash of an empty one). A request with `x-host-key` is then the `host` kind, which reaches only `GET /v1/host/settings` (the listed fields; a secret only as set or not, never its value or reference) and `POST /v1/host/settings` (a proposal, a secret field only as the host's `{ ref }`). The proposal is `alwaysHuman`: it always waits in Automation › Approvals, where an Owner sees each plain value as it was and as it becomes, the secret's reference, and a line when a saved secret will be sent to a new server (without encryption when security becomes none), and it is set, as Admin › Services would, only when an active Owner approves it; another approver a rule names is refused when it runs. The key carries no scope of its own, so its holder can't widen it; every other caller is refused on those routes, and the host on every other route, owner-only ones included. A changed hash stops the old key, and a proposal it left waiting can't run (`requester_gone`). Every read, proposal, refused literal secret and approved change is audited without values; the actor ID on those rows is `key:` and the first 12 hex characters of the key's hash, a fingerprint, never the key. Both routes say `actorsOnly: true`: only the kinds in `actors` may call them, the kernel's kinds included, so `can` answers no for everyone else. The decision table: [plans/hs1-table.md](plans/hs1-table.md).

## Authorization in code

- **Admin routes declare their roles** in the route schema; a Fastify hook rejects others (403, naming the missing role). **Action routes** also carry `risk` and `alwaysHuman`, so the admin button, the API, MCP tools and AI agents pass the same check (`checkAccess`, then the [rights](#rights-in-an-account-w9) of a route with `part`; `runAction` outside HTTP). An API key (actor `client`) carries a subset of its operator's roles; an MCP client acts with its operator's. Machine doors and agents reach only offered routes, and an agent has no roles: its code names its tools ([CONNECT.md](CONNECT.md#one-action-four-doors)).
- **Member routes** check the account in the path; **profile routes** (`actors: ['device', 'profile']`) check the profile the device acts as, `ctx.actor`.
- **Managed profiles (v0.2).** A member lists and adds profiles under `/v1/accounts/:accountId/profiles` and changes one at `/v1/profiles/:profileId`; every route is scoped to the accounts the member belongs to, and settings are checked by the product's schema. The Owner searches profiles by name or display ID, opens one (an audited read, with `pausedAt`), makes test profiles, and pauses and resumes one (v0.6), under `/v1/admin/profiles`.
- **People's safe actions (v0.6)** are Owner actions, each audited, always human (a machine's or an agent's call waits in AI drafts for a person, whose approval runs it) and offered to machines, carrying nothing sensitive: `identity.resend_email_check`, `profiles.pause_profile`, `profiles.resume_profile` and `devices.remove_device` ([CONNECT.md](CONNECT.md#what-buffcore-offers-v06)). Their drafts name the account or profile by display ID, never by name or address.
- **Resource checks live in services,** so jobs and WebSocket handlers get the same protection.

## Audit

One table, `audit_log`, records:

- **every operator write,** including inbox approvals, edits and rejections, kill-switch changes and publishing;
- **every action an AI agent takes;**
- **every write through an API key, OAuth client or MCP client** (v0.6), with the key or client named in `via` (`api-key:<key>`, `mcp:<client>`), including a call that waits for a person or is refused by its dial;
- **a short, named list of sensitive reads.** Core: opening an account, a managed profile, a safety flag, a session replay or a support conversation; exports. Products name theirs (a tutoring app: a learner's map, evidence snippets).

A routine report route may set `audit: 'none-for-machines'`: a machine's successful call omits its automatic row, while people's calls, refused or failed machine calls, and explicit `server.audit` entries keep their audit behavior. Start refuses this mark on an `action` or a route that `carries` sensitive kinds.

A `sensitive-read` route a screen refreshes may be bound with `handle(route, handler, { auditOnce: { key, seconds } })`: `key(result, request, ctx)` names the state read (for example its ID and version), and a successful call whose person, route, object, account and key already have a row younger than `seconds` (300 unless set) writes none, so an open screen writes one row per state per window instead of one per refresh. The key is stored hashed but not secret: build it from IDs and versions only, never from field values. The audit module checks and writes under one database lock on `audit_log`, so several API processes and a restart share the window; a key that can't be read writes an extra row, never none. The window reads each API process's clock, so clock drift between them (seconds with NTP) stretches or shortens it by that much. Denials, errors, flows, approved runs, calls by a machine (through a door or a credential, or a kind a package adds that isn't read as people), and explicit `server.audit` rows are recorded every time: only the pipeline can mark an entry for deduplication. The screen isn't matched: a person reading the same state from a second screen within the window writes no row, since the person, object and state are already recorded. Start refuses `auditOnce` on a route that isn't a `sensitive-read` or is an `action`.

Each row holds who (operator, member, profile, device, agent, client or system), what, when, from which screen, and the result; no reasons, and no personal details beyond the object reference. Screens with a named sensitive read show an audit line ([ADMIN_SHELL.md](ADMIN_SHELL.md)). Members' own changes (consent, devices) live on those records. Retention is product policy (a tutoring app: 7 years, proposed).

## Later

- **Scale:** organizations with SSO and rostering (a tutoring app: districts, schools, classes; Clever, ClassLink), with Postgres row-level security.
- **Self-managed older users:** a managed profile grows into its own login (a tutoring app: grades 6+).
