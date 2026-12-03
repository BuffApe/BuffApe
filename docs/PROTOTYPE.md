# The prototype

Every BuffCore product has a living, clickable prototype at a URL. It uses the same components and theme as the real app and runs on sample data. The same agent that writes the product's code builds and changes it.

The whole process — brief, journeys, design system, working prototype, build — is [PROCESS.md](PROCESS.md). This document is the prototype stage: the app, and the scenes that prove it.

**Versions and approval live in the product's repository**: the viewer, snapshots and checks, the data model and export, and `prototype/versions/<change>.json`. Each change has numbered versions and one approval in force at a time: anyone with the right can replace an agent's recorded choice, and only a person can replace a person's approval, with the newest version (step 4). Comments and collaboration can be added by a cloud; BuffCore needs no `prototype` module, routes or inbox kind for the record.

It plays the role a design tool like Claude Design or Figma would, without a gap between design and code: **the approved screens are the screens that ship.**

Studio approvals follow the [development level](WORKBENCH.md): Autopilot may record Brand and Prototype approvals as agent choices where the applicable rule allows; rules naming people still require their people.

**Direction:** the prototype keeps growing:
- real screens on a pretend backend (the substrate in memory);
- published components;
- a synced desktop-and-phone review with comments submitted in rounds to a Design agent;
- each version a diff into development and testing.

This document changes as each part is built.

## Screens are views

- **A view** is a screen's UI only: props in, UI out, no data fetching and no side effects. It lives with the app (`apps/app/src/screens/…View.tsx`, or the admin console's equivalent).
- **The prototype renders views with sample data.** The real app renders the same views with real data and actions.
- **A new screen starts as a view** in the prototype, before any route, data or action exists. Implementing it means adding the route, the data and the actions; the view itself doesn't change.
- **Admin screens work the same way,** in the admin console's frame.

## The app, the store and the journeys (pilot: the workbench, 2026-10-25)

A prototype is **one running app**, not a gallery:

- **The app** is the product's real shell, routes and views, built from the design system's components and the app's own. A component the prototype needs is added to `design/components/` with its showcase scene, and ships when the prototype is approved.
- **The store** holds one in-memory model of records keyed by ID. Live screens and saved scenes read their lists, counts and totals from those records. The template links messages to people and sums entries for the balance. The product's invariants test checks named seeds and each journey step, including recipient opt-out and the balance against its history. `ape prototype data` reads the sample rows for the build's records and fields.
- **A state** is a named seed of the store, the screen, and the session (signed in or out). The **base state** is the seed a journey starts from.
- **A journey** is a short list of actions from a base state, each with the screen it lands on. A person can play it, step it, or take over. A branch that matters is another state or another journey.
- **Scenes remain** for snapshots and approval: a scene is a saved state (store seed and screen) rendered alone. The app is what gets reviewed; the scenes are the proof.

A prototype's journeys are a demonstration, not a specification. Start with one or two a person
actually walks, and add one where a decision branches. The build's end-to-end tests grow from the
journeys that ship.

The build reads the same types and actions: the in-memory store is replaced by real tables, routes and actions, and the views do not change. The journeys become end-to-end tests; the generated data summary is the records and fields the build must match.

After the snapshot passes, follow the [critique step](PROCESS.md#3--style-voice-design-system) and
the [scoring order in `ape-critique`](../.claude/skills/ape-critique/SKILL.md#read-before-you-score).

The first implementation was the workbench's own app (`ape ui`, W10 and BR26) in its own views. The
runtime it proved now lives in `@buffcore/app-shell/prototype`: the playground's Notes
and the template every `ape create` product starts from pass their own store, states, journeys and
screens to it. A product's home is `prototype/home.tsx`, at `/prototype` on its web app, behind
`__DEV__`; the states and journeys panel is outside the app (a column at 1,000 px and wider, a
drawer below). The viewer's App view embeds the same home at `?embed=1` (no panel, no device
frame), and the workbench's Prototype section opens it.

The studio previews the live draft. Its Journeys list the plan's journeys and plays those the app
lists in `prototype/journeys.ts` (matched by key, or else by title), with the app's others under
their translated `role`.
`?journey=<key>` starts at the first step. Studio previews replay the requested step from the
journey's sample seed, using the same store and reducer as the standalone player. An unknown or
empty journey leaves the home usable. Data shows the named seeds for `full`, `empty`, `loading`
and `error`. A product can map these choices to its own names with `previewStates` on
`PrototypeHomeRoute`.

A document announces a protocol-2 hello (strict JSON, at most 512 characters) with a reply port
owned by that document. The studio checks the exact app origin as the browser spells it after canonicalisation (a default port is
omitted), the framed window and navigation id. On a page served from this computer, `localhost`, `127.0.0.1` and `[::1]` with the same scheme and port
count as one origin, so a dev server that redirects between them still works, and the challenge goes
to the origin the hello came from. When the app's address is the other of `localhost` and `127.0.0.1`
than the page's own hostname (same scheme and port), the studio frames the app at the page's own
hostname so the frame is on the page's own site. If the switched frame times out without a reply or heartbeat, the studio retries at the address as given and uses it for later navigations to that app. The "open in its own tab" link keeps the address
as given, and nothing changes when the page is not on this computer. The app trusts only the studio
origin that `ape ui` prints (`127.0.0.1`; `localhost` redirects to it). The studio revokes the
preceding port and nonce, and issues a fresh nonce to that hello's window at the exact
origin. The app keeps it in module memory, never a URL, Window property, name or storage.
Only that hello's port carries its bounded discovery reply (up to 128 unique journey keys,
localized titles, roles and step counts, available sample choices, and the translated caption of
the current step when requested, at most 65,536 characters) and heartbeats (at most 512
characters). Both sides hold the same two limits (`PROTOTYPE_JOURNEYS`, `PROTOTYPE_REPLY`).
A journey with a bad key, a repeated key, no title (or one over 240 characters) or more than
1,000 steps is left out, and the app says so in the reply (`left`, and `cut` for journeys past
128); the others still play, and the studio lists what it left out in plain words. A reply over
the size limit or with a broken envelope is refused whole and the studio says why; a hello from the framed window that fails a check (its shape or version, its origin, a `null` origin, the navigation id, or not exactly one port) fails at once and the studio says which check refused it, while a message from any other window is ignored; a hello with
no reply and no heartbeat says the app did not answer. In development the app also warns in
its console. Once the page is mounted, it answers discovery without waiting for paint or animation frames.
The route's font gate may delay mounting for up to 15 seconds; a late mount can still answer and recover. A desktop pane can suppress paint while still reporting a visible document. The studio's
deadlines pause while its page reports hidden and restart when shown; a deadline seen over a
second late gets one new window per hello or heartbeat. Missing the deadline disables controls
and shows the failure, but keeps the iframe and its current private port. A late checked hello
starts a fresh challenge; an increasing current-nonce heartbeat on the current port revives the
same document once its discovery is known. Showing a hidden app sends a heartbeat immediately.
A refused hello, malformed reply, frame error or disposed attempt still revokes the port and nonce;
late traffic cannot revive that session. For a silent or failed document with a confirmed running app,
the studio allows one fresh frame per show: after three seconds for a late answer, or after 30 seconds
of failure when no visibility event arrives. A recovered port cancels the retry. Protocol refusals
are never retried; a silent app still has no play controls. The app and studio packages must come from the same release.
The preview controls need a discovery reply and a current-nonce heartbeat. Take snapshot uses its
own browser. The first visible heartbeat
is immediate; increasing safe-integer counters renew a ten-second deadline every three seconds
while visible. A current document may stay interactive indefinitely: completing load is not its
proof. A never-hello replacement cannot inherit its port, even by copying the nonce through
window.name or sessionStorage; window heartbeat messages grant nothing. Every new hello revokes
the old proof immediately. Old, future or missing nonces and repeated or decreasing counters never renew a lease.
Hidden pauses heartbeats and the studio's deadlines; pagehide closes the port and clears the nonce, and unmount stops sending.
An expired preview offers the app's own tab while waiting for a late answer. A new studio attempt waits eleven seconds for hello.
In the studio's preview the studio drives the player over the same port. Before its reply the
home says it plays (`ape:prototype:player`); choosing a journey, Back, Next and a sample-data choice
then each send one `ape:prototype:show` message (the current navigation and nonce, and a journey
key with a step, or a data state; at most 512 characters, read strictly) to the document whose
hello passed, and the app replays its own journey or seed at once, with no reload. The app answers
with a fresh reply, from which the studio takes only the step caption. The studio keeps the latest
choice: when the app says hello again on the same frame (it reloaded itself after an edit), or a
choice was made while its port had gone stale, the new document gets that choice once it is alive.
An app that does not say it plays (an older app-shell) is reloaded at each choice instead. The
frame reloads only for a new address, language or mode, or a retry, and then opens at the
current choice.
No records, actions or credentials cross this connection; readiness grants no recording or approval right.
The iframe uses `allow-scripts allow-same-origin`, with no forms, popups, downloads or top navigation;
the app must have a different origin and authority (a scheme-only address change is refused, since
the existing hosted write gate trusts that authority). The studio's session and write gates still apply.

The trusted parent is the address `ape ui` prints on `127.0.0.1`. Opening the local studio at
`localhost` takes the browser to that same address. Terminal `ape dev` uses the
[studio's default port](WORKBENCH.md) to pass `EXPO_PUBLIC_STUDIO_ORIGIN` to the development app. A start from
the studio uses its bound port, including a custom `--port`. To use a custom port with an app
already started from the terminal, stop the app and start it from the studio. An explicit
`EXPO_PUBLIC_STUDIO_ORIGIN` in the environment or the app's Expo dotenv files takes precedence.
Its `localhost` hostname is normalized to `127.0.0.1`, which the local studio binds and redirects
to; scheme and port stay unchanged. Other hosts stay exact, with no added ancestor or message grant.
The Prototype page offers the app's own tab when an answering app refuses the frame.
Only an exact, canonical HTTP(S) origin is accepted:
decimal IPv4, bracketed IPv6, or lowercase ASCII host labels (an IDN uses its punycode name),
with an optional port from 1 to 65535. Input must round-trip through URL unchanged before the
localhost normalization above. The listener helper
canonicalizes its output (port 80 for HTTP and 443 for HTTPS disappear); explicitly spelling a
default port in launch input remains refused.
Wildcards, escapes, trailing dots, paths, queries, fragments and credentials are refused.
Missing or invalid launch context gives
no acknowledgement or ancestor grant. Metro sets `frame-ancestors` to exactly that origin only
on development home requests carrying `apeNav`. One classifier decodes the path once, collapses
slashes and recognizes the home aliases; malformed paths and ambiguous prototype suffixes are
refused, and unclassified responses admit no ancestor. Case is preserved because Expo's route matcher
is case-sensitive. The console viewer omits `apeNav` and keeps its previous home framing headers.
Only the
immediate studio parent is supported; its own framing protection governs outer ancestors.
Ports share cookies on one host: hosted sample apps need a separate cookie host from the studio.
Static Expo output cannot set response headers; its host must supply route-specific headers before
embedding is enabled. A meta CSP cannot grant `frame-ancestors`; use the app's own tab meanwhile.

## Scenes and flows

The product repository holds them in `prototype/`, in `prototype/scenes.ts`, written with `defineScenes` from `@buffcore/config`:

| Piece | Is | Example (a tutoring app) |
|---|---|---|
| **Scene** | A view with a named sample state | "Parent Home · first week", "Parent Home · offline" |
| **Flow** | Scenes linked by taps, in order, each step with a caption | "Onboarding: language → sign up → add a child → consent" |
| **Sample data** | Synthetic records in `prototype/data/` | The Rivera household, in English and Spanish |

A scene may name a `group`: plain words for the viewer's rail ("Notes", "Reference"). Scenes with the same group sit together, in first appearance order, so a product's own screens can come before the reference scenes; without one, the surface's own group. The workbench's scenes door opens the viewer at `?scenes=1`, which starts on the first app scene instead of the working app.

Sample data is always synthetic, never copied from real users. The app's Metro config watches the product's root `prototype/` and `content/` folders, so editing a scene reloads it without a restart.

- **A scene names its view by key** (`view: 'NotesView'`) instead of importing it: the admin console can't load the app's views, nor the app the admin's. Each surface (`app`, `admin`) has a views module that lists its views by name (`src/prototype/views.ts` in each). `defineScenes<{ app: typeof app; admin: typeof admin }>` checks every scene's props against its view's props, through type-only imports.
- **`defineScenes` refuses** two scenes or flows with the same key, a flow with no steps, and a flow step whose scene does not exist.
- **A scene can have a translated title.** Add `prototype.<scene-key>.title` to the viewer's catalogs. The viewer uses the chosen preview language and falls back to the scene's `title`.

- **A scene has a frame:** `phone` (390 × 844), `tablet` (820 × 1180), `desktop` (1440 × 900) or `admin` (1440 × 900). The default is `phone` for an app scene and `admin` for an admin scene. The product sets its own desktop frame in `buffcore.config.ts` (`prototype: { frame: { width: 1280, height: 800 } }`, whole pixels from 320 to 3840 wide and 320 to 2400 high): the viewer, the snapshot and so the compare and the critique use it, and a new frame re-shoots the desktop scenes.
- **An admin scene may show the app:** a `DeviceFrame` (from `@buffcore/admin-shell/prototype`) whose `src` is an app scene page (`sceneUrl(appUrl, key, look)`). The snapshot waits for every framed `/_scene` page to draw, in the language its URL asks for.
- **Before each picture the snapshot waits for the page's fonts and pictures** (`document.fonts.ready` and every `<img>` loaded or failed, lazy ones loaded at once), in the page and each framed `/_scene`, for at most 10 seconds. Past that it takes the picture as the page is and adds a hint naming the scene; the scene's other looks then wait at most a second.
- **An app scene may set a person's scale** (`scale: 1.3`; default 1), so its snapshots show the app as that person sees it ([THEMING_AND_UI.md](THEMING_AND_UI.md#runtime-theming)).

## The viewer

At `/prototype` on the admin console's development server (for BuffApe projects, `<project>.buffape.app/prototype`):

- **The app, first:** when the product has a prototype home (`createPrototype({ home: true })`, as the template and the playground do), the viewer opens on **The app**: the working home embedded at `<appUrl>/prototype?embed=1`, filling the page with no device frame, and a link to open it in its own tab with its states and journeys panel. The scenes and flows are one rail item away; the viewer never lands on a gallery when the product has an app. A product made before the home keeps the gallery (the option is off by default).
- **Frames:** phone, tablet, desktop and the admin console; click through flows or jump to any scene.
- **Studio tablet previews:** app and console can rotate between portrait (768 × 1024) and landscape (1024 × 768), fit the available width, and remember orientation across scene and device changes without moving the journey step; desktop hides rotation and explains the remembered choice.
- **Switchers:** theme (the starter themes and the product's), mode (light, dark, high contrast and the theme's extras, which a product names with `admin.prototype.mode.<mode>` in its admin catalogs; without that, the key in words), language (the product's, plus the pseudo-locales `en-XA` and `ar-XB`), text scale (100%, 115%, 130%).
- **Text scale:** each app scene shows at its own `scale` until a scale is picked; from then on the picked scale wins for every app scene. Admin scenes stay at 1 (the menu is greyed out).
- **Scene pages:** each scene is an iframe of a bare page that shows only its view with its sample props, with no sign-in, API calls or events: `/_scene?key&theme&mode&locale`, plus `&scale` once a scale is picked. Admin scenes load from the admin's server, app scenes from the app's web server (`appUrl`). The product's `_scene` route passes every one of these to `createScene`'s component (`scale` included). With no key or an empty key, an app `/_scene` page shows its preview scene: the first app scene whose key is neither `sign-in`, `home` nor `settings` and does not start with `design-`; else `home`; else the first app scene outside `design-`. With none left, it reports that there is no app scene to preview.
- **On a phone:** the same scenes in a development build, or later in the BuffApe Preview app.
- **Later, when needed:** the **theme panel**, when a product re-themes, first the BuffApe dashboard (adjust a starter theme's colors, fonts, shape, density, depth, motion and style choices with every scene changing live, and "Save as draft" into the product's theme file; see [THEMING_AND_UI.md](THEMING_AND_UI.md)); **share links** (read-only and expiring, with token sign-in, for testers and advisors, with the first development server).

The viewer and the scene pages exist only on development machines and development servers, and in a commit's [static export](#a-commit-as-static-files). They read nothing from the API. Prototype code is never part of a production build: the products load it behind `import.meta.env.DEV` (admin) and `__DEV__` (app), and a build test checks that the admin's production build has no viewer, scenes or sample data.

The template's Public Sans, Nunito and IBM Plex Mono fonts use the SIL Open Font License 1.1. Expo copies their notices from `apps/app/public/assets/assets/fonts/` into web and native exports. The web export places them next to the font files.

## Iterating

The person tells the agent what to change, today in Claude Code, later in the BuffApe dashboard's chat. The agent edits views, scenes, sample data or the theme, and the viewer reloads. Each round of changes is a commit.

## The comp

Before the scenes, the agent draws the comp: the three deciding screens (the ones people see most,
from the journeys and the structure) as scenes keyed `comp/<name>`. `ape prototype snapshot --scene
'comp/*'` shoots them alone, in the first surface's frame (`Surface:` in `plan/structure.md`:
desktop, the product's `prototype.frame`; or phone), light and dark, into
`prototype/snapshots/comp/<commit>/`. The comp never counts toward the scenes' totals,
completeness, reuse or versions: a whole snapshot leaves it out, and a selection that mixes comp
and other scenes is refused. The studio's Prototype page shows **The look, on three screens**
(each screen beside the picture `design/references.md` lists in the same place, or a neutral
placeholder; under a host only pictures inside the product's folder are shown, since the pictures
usually live outside the repository on the person's own computer) while no look is approved, and on request after. **Approve the look** is a person's,
at every level: the studio's `/api/approve` (`{ kind: 'comp', fingerprint }`, the comp report's
hash) records the approval, its commit and signer in `prototype/versions/comp.json`, saved as its
own commit (`prototype: approve the look`) as a version approval is, and refuses an agent. Agents'
file tools, coding commands and merged branches cannot write it, and a record not made by that
commit does not count.
A redrawn comp is a new look to approve. The prototype and critique skills treat the approved comp
as the reference the scenes must match.

## Snapshots and approval

A snapshot writes into its own Git-ignored `<commit>.run-<id>.<pid>/` folder and replaces
`<commit>/` by rename only after the screenshots, report, data and design finish. An exception
removes that run's partial folder and keeps the previous snapshot; the studio also cleans up
after a terminated child. Before reading snapshots or starting a run, recovery restores an
interrupted publication's newest complete previous snapshot (by the report's `createdAt`) before
removing older backups and abandoned partial folders. Every commit's restore must succeed before
cleanup starts; a restore error is reported without deleting any backups. Equal report timestamps
choose the lexicographically smallest run-folder name; file times are ignored, even after a clock
rollback. An existing complete snapshot wins. Recovery defers any commit with a fresh live PID-scoped
writer, including during the publication rename gap. A run explicitly marked stopped is exempt
from that check; another live writer still defers its commit. This also recovers folders left
by the older format without a PID. The two
publication renames run without an asynchronous yield on Windows and Linux. `--scene` replaces
the selected results and keeps the other scenes and their available screenshots from the previous
report for that commit. It names a kept scene and file when the scene has a problem.
Before each scene batch and before writing the report, the snapshot checks the starting commit and
branch, ignoring file edits made during the run and changes undone before the next check. The
studio keeps the run when another change is selected and refuses a second start while it is active. Its
named `SNAPSHOT_TIMEOUT_MS` is 30 minutes; timeout, child exit and signal failures appear on
the snapshot page and in the existing command log, with the last scene progress. The studio
also prints one failure line. A failed run keeps what the child printed in
`.ape/logs/snapshot-failed-<runner>.log` (from the root the run drew in; `snapshot-failed-snapshot.log` for main's snapshot; redacted, the run's own root made relative and any other absolute path hidden, written and removed only when no link lies on its way). The next failure of that runner replaces it, and only a pass of that runner removes it. A failure with no problem to list shows one
finding at that file naming its cause (the exit code or signal, the time limit, the output limit, or
no result written); a failure with problems lists only those (the problems are the cause; the file is where the whole output went, with no extra finding). The studio gives each scene 120 seconds (`--scene-timeout 120`) and draws the
scenes this branch changed since main first (`--own-first`; a view file in the branch's diff makes
its scenes the change's own); by hand the flag is off and the order is the report's. Take stays offered for 20 seconds after one missed probe of the app (`stack.appRecent`); the page shows the probe's own answer and a click probes again. The output cap remains 2 MiB. A stopped run records no passing proof.
While writing, an unref'ed one-minute heartbeat refreshes the private folder's mtime; PID protection expires at `SNAPSHOT_OWNER_MAX_AGE_MS` (ten minutes without a beat), independently of the studio's 30-minute limit, and finished runs clear the timer before releasing PID ownership.

1. **`ape prototype snapshot`** (with `ape dev` running) opens every scene in the product's own theme (each starter theme when it names none or names a starter, as the playground does), in every mode (light, dark, contrast and the theme's own) and every language, pseudo-locales included. It drives Playwright's own headless Chromium, never the installed Chrome or Edge (whose fresh profiles locked a Windows account out; install it once on each machine with the command in the `ape-prototype` skill, which the snapshot also names when the browser is missing), up to four pages at once, with reduced motion and after running animations have finished. It screenshots each scene in the first language, the whole page and not only the first screen (a page taller than 8 000 CSS pixels is cut there, and the report's scene lists the looks cut in `cut`, and `ape prototype snapshot` prints them as a note, not a problem; a scroller inside a fixed-height page, such as an app screen's frame, is measured and shown whole, by making the window taller for the shot as much as the tallest scroller holds beyond it, so a small list that overflows a little makes the shot a little taller; sideways scrolling, a scroller inside an iframe and a list that draws only the rows in view are not covered): each checked theme in light mode (`<scene>.<theme>.png`), and the product's theme (else the first starter theme) in dark mode too (`<scene>.<theme>.dark.png`). It checks:
   - **text too faint to read, as drawn,** in every theme, mode and language: each piece of text on screen (not hidden, `aria-hidden` or off screen) in its computed color against what is drawn behind it, through every see-through background and opacity. It needs 4.5:1, or 3:1 for large text (24 px, or 18.66 px bold); disabled controls too, since a child still reads the button they wait on. Text over an image or a gradient isn't measured. Each color pair is reported once per scene, theme and mode, in the first language that shows it;
   - **a box past the page's edges** (`clipped`), in every mode: an element whose box runs past the viewport's inline edges, or past an ancestor that clips, with no scrolling ancestor to reach it. A cell cut off at 390 px is a problem naming the scene, the mode and the element; text cut off with an ellipsis is not;
   - in light mode: untranslated text in `en-XA` (text marked `translate="no"`, such as content shown as JSON, counts as data), text cut off, and app touch targets under 44 px;
   - each theme's tokens, contrast included, in every mode;
   - **two different scenes that look exactly alike** (`identical`): in one theme and mode, shots with the same bytes are one problem naming the scenes (a scene is never compared with itself in another theme or mode); make the scenes differ or remove one. Every shot the report holds counts, those kept from an earlier `--scene` run too, and a problem blocks recording a version like any other.

   **Font hints.** The snapshot suggests looking at text that Chromium appears to draw in a fallback family. Each hint names the scene, sampled text, expected family and drawn family. The terminal prints these hints and `report.json` has an optional `hints` list. The hints leave the snapshot status and approval gates unchanged. In each look the snapshot samples up to 60 visible elements and up to 200 characters of direct text per element. It compares glyph counts for the first named theme family using fonts the page has already drawn with. All looks and frames share an 850 ms advisory budget per scene. The scene gives no hints if that budget runs out. System and generic stacks, Shadow DOM and canvas are outside the sample.

   Before timing scenes it warms each used surface. A warm-up that times out leaves the scene to its own deadline. It opens half the machine's available cores in pages, rounded down and capped at four, with about 2 GB of free memory for each page beyond the first. A run drawing admin scenes defaults to at most two after a four-page run lost a scene in the playground. When there is too little memory for the default number of pages, it uses two, or one below 2 GB. `--pages <n>` uses the requested count from 1 to 4. A run still needs 1.5 GB of free memory to start (`APE_SNAPSHOT_MIN_FREE_MB` changes the floor, and 0 turns it off).
   Chromium relaunches after every 40 scenes once the current scenes finish. A module that fails to load gets one reload, and a page that fails to load or goes away during a check gets one retry in a fresh page. A scene check finding fails the run without a retry. The snapshot keeps drawing the other scenes and the report lists every result, with failures named. Theme checks run first and can fail before a server starts.

   On scene pages and their `/_scene` frames, snapshots hide Expo's development toast and refresh indicator in pictures and drawn checks; live previews and ordinary development keep them. Each look is checked for full Expo or Vite error inspectors before its picture and checks and before leaving it, on the page and committed `/_scene` frames. An inspector found fails the scene. Framed reads wait at most 250 ms; unavailable or gone frames are skipped, and the scene's deadline still applies. Console errors and uncaught exceptions still fail the scene; warnings keep their existing behavior.

   A failed module/document HTTP response gets `loadFailures` in `--json` and a scene's `loadFailure` in `report.json`. Page exceptions instead get neutral `scriptErrors`/`scriptError` source details: the browser cannot reliably distinguish a rejected `void import()` graph from a later runtime exception. Both show the file and first error line in the terminal too; existing render problem and retry text stays unchanged. Console errors remain ordinary render problems. Known files are relative to the project, using the surface's server root; unmappable URLs disclose only their origin. Secrets and paths are hidden while bare package subpaths and following error text remain. HTTP failures include complete known import chains of up to eight modules; uncertain, longer and `require.context` chains are omitted. Only configured loopback surface origins are read again, without redirects, for at most one second and 32 KiB; closing the scene aborts the read. Other origins expose only origin and status; unreadable bodies retain the HTTP cause. Passing scenes make no extra requests.

   - **`--scene <pattern>`** snapshots matching scenes. A pattern ending in `*` selects keys with that prefix (`--scene 'design-*'`). Repeat the option or separate patterns with commas. Every pattern must match, and each selected scene runs once in the product's scene order. To finish a failed full report from the terminal, run `ape prototype snapshot --scene` with all its failed scenes. The earlier run must cover the other scenes and match the current commit, clean or dirty state, input fingerprint and design hash. Retained scenes need verified local screenshots and tracked inputs without API calls. The report stays partial and gives the reason when those checks fail. A partial report and CLI JSON give `scene` as a string for one pattern or an array for several. A completed full report has no `scene` field and CLI JSON gives `null`. The CLI can record a version after every check passes, all scenes have screenshots, and the report is saved from clean work. After a failure, **Take** in the studio takes a full snapshot for review. A selected studio run (the optional `scenes` array) gives no review proof, even if it completes the report on disk.
   - **`--scene-timeout <seconds>`** sets the render deadline (default **30 seconds**, positive seconds, fractions allowed). It covers page loading, readiness, rendering, required checks and screenshots. A scene that reaches the deadline gets one fresh page with twice the limit. The run names the retried scenes. An uncaught page exception or console error also gets one fresh page, at the same limit; the run prints the first error's redacted line, and `report.json` marks the scene (`retried`, plus `retryError` after an error). A scene gets one such retry in all: a second timeout or error fails it with that second failure, and the run keeps going. A render error while warming a surface, or after a retry for a page that didn't load, fails its scene at once. The browser closes through normal teardown, and development servers you started stay running. Text and `--json` failures name the scene and use the existing safe diagnostics, including redaction. Render failures exit **1**, and unmatched patterns exit **2**.
   - **`--remake`** makes the last committed snapshot's screenshots again, from the commit checked out (no changes allowed), into the report's folder: only the looks it photographs, without the checks; `report.json` stays as it is. Run it where the screenshots aren't: another computer, or the main checkout after a worker's change is merged.
   - If a view consumes an ignored fixture file, use `--remake` to refresh the screenshots after changing that file, since the checkout fingerprint does not see ignored fixture files.
   A full snapshot can copy an unchanged scene's checks and local screenshots from a committed ancestor report. The studio marks each copied scene with its source commit, and the report records each screenshot's SHA-256. Changing a scene's plain props redraws that scene. Changing an imported file redraws the scenes on the surfaces that load it, so a change confined to the admin leaves the app's scenes reusable and a shared import redraws both. Browser changes, unresolved imports, API calls, and missing or changed screenshots also require a redraw. The fingerprint does not cover views that read the clock, random values, or the development server's own environment. Post-merge snapshots use the same rule. A full snapshot therefore costs at most the scenes whose inputs changed (plus any that cannot be reused, and everything the first time): use `--scene` while you work, and take one full snapshot when a person is to look at a version, before a milestone's approval and before a release.
   In a change's own worktree the snapshot runs on its own: it starts that worktree's admin and app on ports the system gives that run (with a stand-in where the API would be, so its report says `api: "stand-in"` and a scene that calls the API is drawn without one and never reused), from an environment built only from the tracked `.env.example`; it never uses main's servers, `--remake` is refused there, and the root `.env` is not read (the admin's and the app's own gitignored `.env*` files are still loaded by Vite and Expo, and their public values count in the fingerprint). One snapshot runs per worktree and two per repository, and main's snapshots never wait for them. After a full snapshot with no problems taken over saved work, its screenshots are kept for the main checkout (`.git/ape-validation/shots/`, the newest 20 folders, each named by the exact bytes of `report.json`), so a merge's check copies unchanged scenes from them even when the worktree is gone; every copied byte is hash-checked against the committed report. A snapshot stopped by Ctrl+C, a closed terminal or a catchable stop takes its servers down with it and frees its locks. **Known limit:** on macOS and Linux a hard kill (SIGKILL, which is what the studio's Stop sends, to the snapshot process only) cannot be caught and leaves its two servers running (about 2 GB): find them with `lsof -a -d cwd -c node` (their working folder is the worktree's `admin` or `app` folder) and `kill` them; on Windows the stop takes the whole tree. **The terminal door guarantees less:** a person who runs the snapshot in their own terminal runs the CLI with that shell's variables, and the CLI imports the branch's `prototype/scenes.ts` and `buffcore.config.ts` in that process, so branch code can read them; the servers still get only the built environment. A branch an agent wrote is snapshotted from the studio.

2. **Commit the change with `report.json` and `data.json`.** The commit is what gets reviewed: its views, its scenes and its snapshot's report and data model. The report's folder is named for the commit checked out when the snapshot ran, the one before; the commit that holds it is the one approved. The `ape-prototype` skill walks an agent through the loop.
3. **Record a version:** `ape prototype version C-012 --why "Simpler first journey"` records the full snapshot's source commit as the next version in `prototype/versions/C-012.json`. One run takes several changes from the same snapshot (`ape prototype version C-012 C-013 --why "..."`): all are recorded or none, `--json` then answers `records` (a list, in the order named) instead of `record`, and outside the studio (the command line and MCP `prototype_version`) another change's uncommitted record that Record could have written from this same snapshot does not count as a change to the checkout. Each change must exist in `plan/changes/`, the checkout must be unchanged, and the commit must hold a snapshot's `report.json` and `data.json`. A partial, failing or incomplete report is refused, and so is one taken over unsaved work: `report.json` says `dirty` (anything uncommitted in the repository except the untracked files in this product's `prototype/snapshots/`, asked again once the scenes are drawn), and Record refuses `dirty: true` or no `dirty` at all (an older ape): save the work and take the snapshot again. Record also derives the design hash and the sample data model again from a clean copy of the commit and refuses a report that differs or a derivation that fails. The copy holds the commit's own bytes, never the working tree, workspace packages included: each `node_modules` beside a committed `package.json` is rebuilt there, an entry that links to a folder of the repository points at the copy's folder, anything else under a `node_modules` folder is linked in and trusted as an installed package, whoever wrote it (an untracked folder a turn wrote there too), and a module the child's own thread loads from anywhere else (the real checkout, an absolute path) is refused; a Worker thread's loads are not seen. A commit whose paths are not the same files on every disk (two that differ only in case or Unicode form, a folder included, or a name with a character Windows reserves, a trailing dot or space, or a short-name alias that Windows reads as another file, such as `notes.ts::$DATA`, `notes.ts.` or `PROTOT~1`) is refused on every platform (each file of the copy is created only once), and so is a commit over 50,000 files or 1 GiB. A copy a stopped Record left is removed by the next Record after an hour. The commit's theme and sample-data code run in the copy in a separate process, not a sandbox: it has your own rights (no Node permission flags), so it can write wherever you can, the installed packages through the `node_modules` link included, and a process it starts can outlive it; Record's own process loads none of that code. That catches a snapshot whose unsaved edits were set aside before Record, and it means sample data must read only committed files and give the same values every time it is read (no dates from the clock, no random values). Not proved: Record does not draw the screens again, so screenshots made on purpose from unsaved screen code, under a hand-written report, are not caught; nor are files read with `fs` outside the copy (the real checkout included), the network or the environment, what the installed packages do, or committed code that deliberately answers Record differently (a Worker thread that loads the real checkout's files, say). A snapshot over unsaved work is still the way to look at work in progress. The CLI and the studio use one source rule: the report's source must resolve to HEAD or an ancestor, and between that source and HEAD only the version's own records may change (the set Approve accepts too: snapshots, `prototype/versions/`, `plan/changes/`, `design/approval.json`, `plan/approvals.md`, in this product's folder when it is in a repository subfolder; a name is compared exactly, leading whitespace included, and a submodule's pointer always counts as a change). Saving the snapshot files enables Record, and so does recording and approving another change first; any other changed file makes it stale and Record names up to three of them, so snapshot every scene again. The studio reads the server's `recordable` field and rechecks the proof after the file review and save. The record holds that full source commit hash, sha256 fingerprints of the exact report and data, the report's design hash, the reason and the time. Commit the version record too.
4. **Approve one version** after looking at its snapshot report (screenshots made again with `--remake` where needed), problems and viewer: `ape prototype approve C-012 [--version 2]` defaults to the latest version. For terminal approval, a person types `C-012` to confirm. The same file records the approved version and signature: git's `user.email`, time, full commit and `<report>:<data>:<design>` fingerprint. A completed person-approved version is preserved by later drafts. A person can replace it by approving the change's newest saved version (the studio's Approve button, or `ape prototype approve C-012`, which then means the latest), with the same rule and rights as a first approval; an agent or Autopilot cannot, and an older version cannot. Until the new version's signatures hold under the rule, they wait in the record's `pending` and the earlier approval stays in force (a merge in the checkout reads it; a merge through a host approval authority needs the newest snapshot approved, so it waits, as it did once that version was recorded; so does coding, which says "A newer version (v4) is recorded and waits for approval.", with "1 of 2 signed" once someone signed); recording a newer version drops them, and once the rule's window closes the round cannot complete, so record a new version. The signature that completes the rule replaces the approval in one write, and the replaced approval stays in the record's `superseded` list with its signatures. The record has no lock, as before: two signatures saved at the same moment from two places can lose one, so check the record after signing. With a host approval authority the host holds the signatures: the newest version whose grant holds under the rule stands (a partial grant displaces nothing), except that a person's approval, one with any person's signature, gives way only to a grant people alone signed, as in the record; Autopilot leaves a newer version beside a person's approval to a person. In BuffCore's repository the owner approves. Commit this record. The workbench can call the same approval write on the person's click.
   The studio's Approve answers by what the evidence covers, not by HEAD moving: it refuses, naming each difference, when snapshot files wait uncommitted (save them or set them aside), when the report, data or design the record holds is not what HEAD commits, or when any file in the repository changed between its source commit and HEAD other than the version's own records (the set listed under Record). Any other changed file makes it stale, so an upgrade's `package.json` or lockfile change makes pending versions stale: take a new snapshot. An unexpected error is logged and answered as itself, never as a stale snapshot.

`ape prototype versions [C-012]` lists versions with the approved one marked. `ape prototype compare C-012 v1 [v2]` (a version is `1` or `v1`) lists data-model changes, whether the design hash changed, and scenes added or removed; without the second version it compares with the checked-out commit's snapshot, and says so when nothing changed. A comparison that cannot run names its cause in one sentence, and `--json` gives it as `reason`. All four commands accept `--json` (0 ok, 1 refused by the record, 2 could not run), but approval under `--json` or without both terminal streams being TTYs exits 2. There is no MCP approve tool; terminal approval requires a person.

**Group approvals:** a product may add `plan/approvals.md` with YAML front matter; a missing file or null entry keeps approval without a named-person rule, but a present file without front matter or with a bad entry fails closed. Only `brand`, `prototype` and `merge` accept non-null rules today; `release`, `money`, `places` and `plan` rules are refused until enforced. Rules are `{ kind: one, of: [email, 'role:name'] }`, `{ kind: two, of: [...] }`, or `{ kind: majority, of: [...], by: 'YYYY-MM-DD' }` (an ISO UTC timestamp also works). Every kind reads committed main's policy when main exists; before main exists it reads the local file. A majority needs more than half the distinct named entries, signed by the deadline; a date includes the whole UTC day. Late signatures do not count, and a timely approval keeps holding afterward. The first signature pins the rule and version; distinct people sign the same fingerprint until it holds. Prototype signatures name the version's commit; brand signatures each name their own HEAD. Recording a new version drops a partial approval, preserving a completed one. `approvalHolds(approval, now)`, build checks and studio polls distinguish a partial record from approval. A host supplies the signer's email or name and role membership; local Git emails are self-declared, so a rule binds people only behind a host's sign-in, and a record is only as trustworthy as who can commit to main. Merging follows the development level; its rule checks the prototype signatures before and after the checks. For a change whose worktree is a studio coding checkout (its real path, as Git lists it, is under a `.ape/worktrees` folder; agents write there) they are main's committed `prototype/versions/<change>.json`; for a person's own checkout they are the branch's record. With or without a `merge` rule, a coding checkout's merged record may not add or change `approved`, `pending` or `superseded` beyond main's copy (a studio branch that records a version clears main's `pending`, so its merge is held with the same approval-records refusal: record versions on main), and every merge refuses a branch that edits another change's record or changes any path with `~` followed by a digit in a name (on Windows such a name can stand for another one, as `PROTOT~1` for `prototype`). This binds what Claude's file tools let a coding turn write, and Codex's sandbox while it cannot write the repository's `.git` folder (not verified here; a sandbox that lets a turn commit can, and is not bound). It does not bind code a turn wrote and then ran outside a sandbox (`pnpm test`, the `.githooks` that `git commit` runs), OpenCode's open shell, or a studio that mounts the repository read-write: those can change Git's record of where the worktree is, and can commit to main too. A team that needs approvals agents cannot forge uses an `approval` adapter on a host. Configure the prototype rule to satisfy both. The progress screen waits for the owner's approval.

The studio reads scene identities on mount and Retry through `GET /api/prototype/scenes`, using a fresh child with a five-second timeout and a 128 KiB output cap; concurrent reads coalesce and state polls never load project scene code. It uses the first console scene at the project's console server, explains missing, loading and unreachable previews, and keeps the selected app frame mounted when switching surfaces.

The scene runtime renders the view and a DOM-free readiness signal inside the same Suspense and error boundaries. The signal posts the rendered key only after the view commits; fallbacks report loading or failed, and an unknown key reports missing. Existing product views need no changes, their props stay unchanged, and the signal adds no screenshot content.

The live viewer always shows the current work. `--json` on `snapshot` and `data` gives programs a stable result and exit codes ([AI_NATIVE.md](AI_NATIVE.md#machine-readable-output)). The workbench (`ape ui`, [WORKBENCH.md](WORKBENCH.md)) shows the app and runs the snapshot from a button; the scenes are its other door.

**Milestone versions:** AP1.1 contains the library for `prototype/versions/milestones/M-NNN.json`: numbered source commits, report/data/design fingerprints, reason, time, source-derived `covers` and optional approval history. The library validates membership against the source commit and rejects changed briefs, moved changes and tampered history. It grants no milestone approval. Milestone versions arrive with AP1.2, including their recording, bound artifact identity and approval writes. Until then every approval reader and the change view refuse an exact `M-NNN` key or malformed key-like value (starting with `m-`, ignoring case and leading whitespace). All other roadmap headings retain legacy approval behavior, including absent, empty, null or numeric fields and malformed non-key headers; main's existing header validation still applies.

In this release the refusal is checked when an approval is read. An approval read while a change file is being edited into a milestone key uses the file as it was when the read began: the call can return an approval, start a coding turn, serialize the studio, record a held loop approval or complete a hosted approve for that change, and the next read sees the edit and refuses. The window is the time of one waiting call (a host answer, a Git read or a queued step), and the approval used is the change's legacy approval (or the absence of one that its rules allow). AP1.2 adds the freshness check at the point of use.

**The limit of what keeps a milestone approval:** after an approval completes, backend, test and docs edits keep it unless the approved prototype reaches them. The scan judges only what git shows changed, and it trusts `node_modules` as installed: a package counts as outside the product only when the approved commit's lockfile names it as a registry install (a plain version, resolved by an integrity hash alone). Anything running as you can change installed packages directly, outside git, and that is out of the scan's reach. One case is caught: a changed file with another hard link (an installed package's file linked to a product file, say) counts as a design edit, since an edit in place changes both; an editor that saves by renaming breaks the link.

In Studio, Run comparisons and change runs show a failed result with the generic comparison or failed-run sentence instead of the milestone refusal sentence.

**Backend-only edits and the toolchain:** whether an edit after a milestone approval is backend-only is decided by reading what the protected files reach. A bundler, test or Babel configuration counts as readable only when it is a stock file: the exact bytes the product template wrote, at the path it wrote them (`apps/admin/vite.config.ts`, `apps/admin/vitest.config.ts`, `apps/api/vitest.config.ts`, `apps/app/babel.config.cjs`, `apps/app/metro.config.cjs`, `apps/app/vitest.config.mts`, and the `.js` names older releases wrote; the list is `packages/cli/src/commands/prototype/milestone-stock.json`, which `node scripts/stock-toolchain.mjs` in `packages/cli` regenerates from the template and the release tags). The stock Metro config's resolver is modelled: its six singleton packages also resolve from the app's folder, and every file under the app's folder counts, since Expo Router bundles its route folder, test files included. The template's format hook (`.claude/hooks/format.mjs`) and lockfile script (`scripts/bootstrap-lock.mjs`) are stock by the same rule: they read the disk when they run, so only their stock bytes are read, for their imports. Any other bytes or path (a product's own config, one edited byte, other line endings) makes the answer unavailable by name, so the product takes a new snapshot after backend edits. The scan finds imports with a small tokenizer, so a commented-out import or export, or one inside a string, is ignored; a file it cannot tokenize for certain (an unterminated string, a `/` after a `}` or at the start of a line after a name, an HTML-like comment, a generic arrow in a `.tsx` file) is refused, and so is any use of `require` or `import` other than a literal import (`require?.(…)`, `require` as a value). File kinds ignore letter case (`Metro.config.cjs` is a Metro config). A refusal names each file that blocked the scan and why: it reads the disk when it runs, it names a path outside the repository, or the scan cannot read it or what it names (a file kind or form it does not follow, a missing file, a package folder). Accepted limits: comparing two trees takes about 2.5 s on a 46,500-file repository (over the 1 s target), and a scan that reaches more than 5,000 files (the protected files and what they reach) is always unavailable; the refusal says so, with the limit, and the cap stays.

**What else the scan reads:** a JSON data file's strings, keys or values, that look like a relative path (a folder separator or a file extension, no space) and name a file or a folder in the tree make it an input, from the JSON file's own folder; one that leaves the repository, or a data file that is not JSON, blocks. CSS `@import`, `@plugin`, `@config`, `@reference`, `@source` and `url()` are read in any letter case, and a `file:` URL blocks. A bundler, transpiler or CSS configuration in a folder above the product blocks, and a change to one counts as a design edit. A plain builtin name (`events`) is the builtin only when no package of that name is installed (a `node:` name always is). The brief, the journeys, the structure and every other `plan/` file except the roadmap, the changes and the rules are protected files: the design agents read them, so an edit to one counts as a design edit.

**Still undecided:** the scan refuses a file that loads or runs code in a form it can read (`eval` or `Function` in any use, a function's `.constructor`, the `vm` and `module` builtins, `require` as a value, a computed `import()`, `import.meta.glob`, a worker that is not a literal `new URL`, `importScripts`, a timer given a string). It still cannot decide a name built at run time that reaches one of these (`globalThis['ev' + 'al']`), code a string, a blob or the page holds, `fetch` of a served file, or what a program started by `child_process` loads; the list is in `milestone-hidden.ts`. YAML, TOML, XML and CSV data files are not read for paths.

## A commit as static files

`ape prototype export [<commit>]` writes the prototype of a commit (the one checked out by default) as static files that run from any plain file server, with no API, database or development server: for always-on hosting (BuffApe's preview domain), public prototypes and "Start from this prototype".

- **Built from the commit, checked out and unchanged:** it refuses another checkout. `export.json` names the commit.
- **Two development builds of that commit** (production builds leave the scenes and sample data out), laid out as one site served from its root: the app's scene pages (Expo's web export) at `/_scene/`, the viewer and the admin's scene pages (Vite) at `/prototype/` and `/prototype/_scene/`; `/` opens the viewer. The admin's `main.tsx` asks `isPrototypePage(location.pathname)` (from `@buffcore/admin-shell`), which knows both layouts. It goes to `dist/prototype-<commit>/` (`--out` to change it).
- **Served under another path** (`--base <path>`; by default the export is served from the site's root, as before): `--base /s/abc/` plays from `<origin>/s/abc/` only, and `--base ./` from any path, with the viewer's files relative to its page. The entry `index.html` stays at the export's root; the viewer's files, the app's files and the viewer's routes follow the base. Under a plain path each page knows its root from the build; only `./` finds it from the address, with leading slashes collapsed and only as a path on the page's own origin, so an address such as `//other.example/..%2Fs/abc/_scene/` never makes a page load files from elsewhere. The pages name that root (`__APE_EXPORT__`), and only then does `isPrototypePage` take a path ending in `/prototype/` that is not at the server's root: on a development server it keeps to `/prototype` and `/_scene`. The app's scene page gives the app's router `/_scene/` in the address (a rewrite with no request: Expo's router follows a base path only in production builds, and the export's are development builds); reloading that frame asks the origin's `/_scene/`, which is no copy's. A base that is not `./` or a plain path (letters, digits, `-`, `_`, `~` and dots; no scheme, `..`, quotes or shell characters) is refused. It plays inside a frame sandboxed with `allow-scripts` alone: nothing needs cookies, storage or the parent page, and storage that throws there is skipped. Such a frame's origin is opaque, so the browser fetches the viewer's module scripts and the fonts as cross-origin requests: serve the export's files with `Access-Control-Allow-Origin: *`. The console asks for its optional `console.json` under the base; only the app's development build tries its live-reload sockets at the origin's root, and goes on without an answer.
- **Development builds, so nothing secret in them:** an export holds the scenes' sample data, and also the builds' source maps and every `VITE_*` and `EXPO_PUBLIC_*` value inlined at build time (as any development build does). Keep secrets out of those variables and out of the source before you export or serve a copy to anyone.
- **No backend is needed:** a scene is a view with its sample props. The pretend backend isn't built yet; when it is, it must run in the browser (in memory, no Node or Postgres) so the export keeps working.
- **The app home is not in an export:** the export is a commit's scenes (the proof), not the development app; the viewer has no App view when there is no app address (`appUrl`), so it starts on the first scene.

## The data model

`ape prototype data [--change <id>] [--check] [--json]` lists the records and fields the prototype's sample data implies, so a reviewer approves the data model with the screens:

- **Records:** each exported list of objects with an `id` in `prototype/data/` (its export's name, e.g. `notes`), with its sample rows. Lists without an `id` are a view's own lists, not records.
- **Fields:** in the order the rows name them, each with a type from its values (`text`, `number`, `boolean`, `date`, `datetime`, `list`, `object`; `unknown` when every sample is empty), whether every row has a value (`required`), and an example.
- **Relationships, in words:** a field `<name>Id` (or `<name>_id`) points at one row of the record named like it; `<name>Ids` at any number. "Each row in notes belongs to one row in accounts (accountId)." A `displayId` is a short ID for people, not a link.
- **Changes against the approval (`--change C-012`):** records and fields added and removed, and fields whose type or `required` changed. The record names the approved version's source commit; the report and data are located in the committed snapshots by their recorded fingerprints, since the source commit can predate those files. No checkout or database is needed.
- **Check the sample files (`--check --change C-012`).** Run this in the change's checkout while building and in its checks. A sample file under `prototype/data/` that any of the change's own commits touched after its approved version exits 1 and is listed as the change's own, whatever the commit did (new, edited, deleted, renamed, mode or link) and even if main made the same edit or the change later reverted it; a commit that leaves the tree unchanged (for example, only line endings that Git normalizes) touched nothing. Own commits are those on this checkout's history and not on main, after the approved version; an edit made before the approval is already approved. Files that arrived through history shared with main, and that no own commit touched, appear together on one line ("from main"), including new files and files with imports. The check must run on the change's own branch or on the merge command's candidate commit; a detached or unrelated checkout, an octopus merge among the own commits, a missing approval or branch, unreadable Git history, a model that cannot load, or any sample-folder file that is edited, untracked, ignored, assume-unchanged or skip-worktree leave the status unknown and exit 2. Git reads an old merge with today's `.gitattributes` merge drivers, so re-run the check after changing them. JSON keeps its keys: `ownFiles` and `mainFiles` decide `ok`, `changes` still lists every model difference that no named other change explains (so it can list a record that only main added), and `excused` lists only additions in files that every shared commit since the approval gives a named other change.

## From prototype to product

- **Only approved screens are implemented**. The agent wires the approved views to routes, data and actions.
- **The approved view doesn't change when it is wired** (`git diff` of the view after approval is empty). A person can compare the built screen with the approved screenshot, side by side; they match, since the views are the same.
- **Changing a feature starts in the prototype again:** change the scenes, approve, then implement. The prototype stays true because it shares its views with the product.

## Outside design tools

Optional. Exports or screenshots from Claude Design, Figma or anywhere else can go in `prototype/reference/` for the agent to work from. The prototype is the source of truth.

## Records

- A snapshot's `report.json` and `data.json` are committed in `prototype/snapshots/<commit>/`; its screenshots stay on the computer that took them, made again from the commit when needed.
- Versions and their one approval are committed in `prototype/versions/<change>.json`, using `@buffcore/contracts/approvals`' shared schemas.
- Theme drafts are the product's theme file.

## Releases

| Release | Stage | Delivers |
|---|---|---|
| v0.1 | Beta | Themes, starter themes and the view convention (screens as views) |
| v0.2 | Beta | The `prototype` module: scenes and flows, the viewer with frames and switchers, snapshots with automatic checks, versions and approval in the inbox |
| v0.3 | Beta | The text-scale switcher |
| Next | Beta | A lighter loop: one scene at a time, screenshots out of git (made again from their commit), a version as static files, the data model as data, `--json` for programs |
| Next | Beta | Repository versions and one approval per change: `version`, `approve`, `versions`, `compare`; data checks read the approval with `--change` |
| Next | Beta | The prototype loop, design-complete: one home runtime (`@buffcore/app-shell/prototype`), Notes as the reference product with its brief, journeys, design-system voice and component, the app-first viewer, the workbench's door, and the same loop in the template |
| When needed | Beta | The theme panel, share links with token sign-in |
| Later (cloud) | Launch | Pinned comments on scenes and collaboration, with the BuffApe dashboard's chat |
