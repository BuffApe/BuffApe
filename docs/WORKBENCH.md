# The studio

`ape ui` opens the studio on this computer. `--port` sets its port (default: the API's
port plus 10); `--no-open` leaves the browser closed. `--studio` is accepted for one
release as a no-op and prints a notice.
The page title, terminal help and startup address call it the studio (estudio in Spanish).
`ape create` and the product README list its computed port beside the product's other ports.

The studio has four levels of how much the agent does before it asks (`plan/agents.md`; the Level chooser). **You drive** proposes each step and waits for you. **Review** completes one step, then asks for your approval. **Lead** drafts only when you ask. **Autopilot** lets the agent go on by itself: at the end of a turn it takes the loop's choices, saves the step, approves where the product's rule lets an agent (a prototype version only through a fresh approver turn, below), and merges a finished change once its checks pass. It never starts the next build by itself, and a release, deploy or money action always waits for a person.

**What Autopilot decides.** On Autopilot a planning or design turn is told the person chose Autopilot to let it carry on: it decides everything that has a clear best answer, lists each decision as an `ape-for-you` choice line, and asks (`ape-ask`) only what only the person can decide: confirming the Brief's read-back, a fact about them or their business that isn't in their files, or a choice with no clear best answer that would be costly to undo. Its note after the save says what Autopilot did: "Autopilot saved the Brief.", with "It still needs your answer." (or "your answers to N questions") when the turn ended with questions open, and "Autopilot merged C-012. To undo, copy: …" for a merge. The work is saved either way, so nothing is lost. The agent is told to list only the choices it made in that reply. A choice the person kept or changed is settled (the chat remembers the newest 50): listed again with the same words, it is dropped, and a list with nothing new leaves the kept record in place, so the card asks nothing.

**One card asks.** A planning step asks the person anything only in its "Your turn" card (`one/`, `useOneCard.ts`); the pages show no second list, and the brief's Open questions are its own text. The agent's questions from its last ended turn (`ape-ask: turn=<launch-id> <question> // <why it matters> => <recommended answer>`, up to seven) and, on Autopilot, the choices it made (`ape-for-you: turn=<launch-id> <choice> // <why it matters and what changing it would mean>`, up to seven) are one list, asked one at a time with Back: a question with its context, its recommendation as the primary and Answer differently (Write your answer when it recommends none); a choice with its line on why (without one, what Keep and Change do), Keep and Change. The agent writes every question and choice for a founder who is not technical (`ask.plain`): what is decided in the product's own words, why it matters and what each answer leads to, with no plan number, file name or engineering word left unexplained. A turn whose lines still have one (`plain-words.ts`, a pattern check) gets one more turn asking it to write them again; that turn's own lines are shown as they are, and if it asks nothing the first ones stay. Nothing goes until each has an answer; a review lists them, and Send N answers keeps the choices (`POST /api/chats/:id/chosen/keep`) and sends every other answer as one message, one turn (`one-decide.ts`). Answers wait in the tab's session storage per chat and question set (`one-answers.ts`), so a poll or the page drawn again keeps them. The second look's findings stay their own part.

**The second look on Autopilot.** After a planning step's turn writes the step's files, a fresh, read-only reviewer reads the step (`fresh.ts`; off with `review: false` in `plan/agents.md`) and the page shows its findings to fix or leave. On Autopilot the studio fixes them itself (`fresh-auto.ts`): when a look ends with findings, it marks every one taken, records `auto: { at }` on the review and sends them to the step's chat as one turn, in the words the page's Fix sends ("Fix these 3 things from the second look:" and one line each), marked `fresh` so that turn starts no new look. It acts for the person whose turn or Look again started the look, as Autopilot's save does; with no such person, or once the level is no longer Autopilot, the findings wait for the person and the chat says why ("Autopilot left the second look's findings for you: …"). While any turn holds the step's folder (planning chats share the product's), they go when a turn ends. The fix turn answers none of the person's open questions: they stay through it, on the card and in `openQuestions`, and only questions the fix turn asks (and a turn that ends well) replace them; a person's send still answers them. A fix turn that ended failed or stopped without an edit or write tool call gives its findings back, untaken and with `auto` cleared, and the chat says "Autopilot's fix for the second look didn't finish, so its findings wait for you." **Limit:** edits made only through a shell command aren't seen, so such a turn can be given back and its fix sent again. A step gets one look on Autopilot: a planning turn's end sends findings still open (from before Autopilot, say) instead of looking, starts a look only when the step never had a finished one, and otherwise starts none; Look again still runs one, and its findings are sent too. `/api/fresh/:step/answers` (and `/answer`) refuse findings Autopilot already took with 409, so a person's press can't start a second fix turn. Below Autopilot every planning turn's end starts a look and the findings wait for the person, as before.

**Fresh read-only turns (the critique, the selector and the approver).** Each is a new process and a new session of the product's own CLI agent for the job (`plan/agents.md`'s validation agent), never a resume, so never the builder's session even when the builder is the same agent kind; the building turn's variables (every `CODEX_*`, `CLAUDE_CODE_*` and `CLAUDECODE`) are not passed on, except a short allowlist the turn needs (`FRESH_ALLOWED` in `fresh-codex.ts`: `CODEX_HOME`, Codex's CA certificate and Claude Code's sign-in variables); `HOME` and the CA variables pass as they are. The prompt goes in, one final answer comes out, the turn has a time limit and its process tree is stopped when it runs over, and the agent uses its own sign-in on the machine. **Claude Code**: `-p` with `--permission-mode dontAsk`, Read, Glob and Grep allowed, writes, web tools and other agents denied, secret files denied, no hooks or MCP servers. **Codex**: `codex exec --ephemeral --ignore-user-config --ignore-rules -s read-only` (a new, unsaved session; the user's config with its MCP servers, hooks and rules left out, the sign-in in `CODEX_HOME` still holds; no trust passed for the folder), `approval_policy="never"`, `--disable` for `apps`, `plugins`, `hooks`, `browser_use`, `browser_use_external`, `computer_use`, `in_app_browser`, `remote_plugin` and `skill_mcp_dependency_install`, the product's MCP server and web search off. `-s read-only` is Codex's own sandbox: no command writes or reaches the network, whatever the product's profile says. On Windows the turn also passes `windows.sandbox="elevated"` and Codex is offered only when the studio's own readiness check finds Codex's elevated Windows sandbox set up (else `codex-sandbox`, saying so). **Not proven here:** the network block and the read-only hold rest on Codex's sandbox (the elevated one on Windows), which no test here exercises live; the tests prove the arguments (Codex refuses a sandbox mode beside a permission profile override, and the sandbox mode wins over a profile in config). **Lost against Claude:** the product's deny-read profile does not apply, so the turn can read secret files in the folder (`.env*`, keys) and `design/critique.md` in the loop; it cannot write them or send them anywhere but its answer. Codex's sandbox lets any read-only command run, so its prompt names the same two checks as the loop's Claude critique (`node <cli>/bin/ape.mjs design check` and `i18n check`), or none; the sandbox, not the prompt, is the guarantee. A product whose `.codex/config.toml` (from the folder up to the repository's root) holds anything beyond `default_permissions`, `[permissions.*]` and the studio's own `[mcp_servers.ape]` (command and args), or that has a `.codex/hooks.json`, a `.codex/agents` folder or a `.agents/skills` folder, gets no fresh Codex turn (`agent-unsupported`): an MCP server or a hook runs outside the sandbox. **No secret leaves a fresh turn** (Claude Code and Codex alike): before an answer is kept, shown or passed on, the studio compares it with the values in the secret files such a turn can read: the files Claude's deny rules name in the turn's folder and, for a linked worktree, in the main checkout, every file in the home's secret folders (`.ssh`, `.aws` and the rest; caches, `buildx` and `commands` folders aside), the home's sign-in files (`.npmrc`, `.git-credentials`, `.netrc`, `.config/gh/hosts.yml`, `.pypirc`, `.claude/.credentials.json`) and `CODEX_HOME/auth.json`, at most 400 files a place (the shallowest first) and 256 KB a file, `.example` files aside. A JSON file's string values and each other line's value (an unquoted `.env` value ends at ` #`) are compared; values under 8 characters, plain lowercase words of 12 characters or fewer under a key naming no PASSWORD, SECRET, TOKEN, KEY or CREDENTIAL (`development`), and URLs without user info that are on the loopback host or have no query, fragment or path beyond `/` are not. **Not caught:** a secret the answer encodes, splits or paraphrases, and one stored anywhere else on the disk. **Not proven live:** the read-only hold and the network block rest on Codex's own sandbox; no test here runs a real Codex turn. An answer that quotes one is dropped: the selector draws the floor alone (`skipped: "secret"` with `file`), the critique is not written and the approver leaves the version waiting for a person, each naming the file, never the value. **OpenCode** has no fresh read-only turn: it has no read-only mode the studio can prove (its overlay rules cover its built-in tools, not plugins or MCP servers from the person's or project's config), so with OpenCode set for validation the selector draws the floor alone (`agent-unsupported`), the critique is left to a person and the approver leaves the version waiting for a person.

**AI approval of a prototype version (Autopilot only).** The building agent never approves its own version. At Autopilot, once a version is recorded, the studio runs its own fresh critique turn for the version's report (never a `design/critique.md` the building agent wrote), then asks one fresh, read-only turn of the agent and model `plan/agents.md` sets for validation (the critique's choice, through the same launch; Claude Code or Codex, below) to approve or decline, with a one-line reason, and only when all hold: the report drew at least the floor for every scene and records the selector (or why it did not run); every check passed; that critique names the report's commit and no P0; and every look the second selector turn added was drawn (the conservative reading: drawn and passed; a full run agrees). Any failed condition, another agent, a failure, a timeout over 180 seconds, an answer out of shape, a decline, or a turn that cannot show a session of its own leaves the version waiting for a person, with the reason. The signature records `agent` and `ai` (`model`, `reason`) beside the commit and time: an AI approval, never a person's. It counts as approved for building to match. The studio's approval card shows it as "Approved by AI (model): reason" beside the approval seal, and a person reopens it at any level with the card's Reopen button or `ape prototype reopen <change>` (it moves to `superseded` with who and when, in its own commit; behind a host, the host's `approval` hook decides). Reopen does not stop Autopilot from approving the next version: leaving Autopilot does. Behind a host, the approval request carries `ai` too, and a host that ignores it still answers a valid approval. You drive, Review and Lead never run the approver. A milestone approval, the comp, releases, deploys and money stay a person's.

Before the first plan, the Plan empty state, kickoff and product README explain how to merge `{"permissions":{"additionalDirectories":["../<folder>"]}}` for one sibling notes folder into the git-ignored `.claude/settings.local.json` by hand, allowing Claude Code to read and change its files; after a refused read the agent panel can also add it with one click (below).

`--lang <code>` chooses the local studio's language (`en`, `zh-CN`, `ja`, `ko`, `es`, `fr`,
`pt-BR`, `tr` or `ru`) and its terminal messages (English or Spanish; English for the
others). Without it, the studio follows the member's stored language when a host gives
it (`viewer.locale`), then the browser's; terminal messages
follow `LC_ALL`, then `LANG`. The page's `<html lang>` follows the studio's language.
The option is local only. A host chooses its locale through `mountStudio(el,
{ token, locale })`, or its page's `<html lang>` when using the bundled entry.

Every local start also prints a six-symbol code beside the address. In a tab left
open from the earlier run, type it under the refusal sentence and press Continue.
It works once, for five minutes from printing; five wrong tries disable it until
restart. The terminal announces use or disablement. Another old tab uses the printed
address, or needs a restart for a new code. The printed address keeps working after
the code expires or is disabled.

`POST /api/code` takes `{ code }` and returns only `{ token }`. This is the sole
tokenless API route: it still requires an allowed local Host, that same address's
exact Origin and `application/json`. All replies are `no-store`, without CORS.
Wrong, used, expired and disabled codes receive the same refusal. Only the local
token guard's 403 (`reason: local-token`) offers the field; hosted mode has no
exchange route. The code stays in this run's memory and terminal, never in files,
logs, child environments or API answers.
The local door remembers admission for this tab through reloads and same-origin navigation until the server restarts, keeping its token in sessionStorage and removing it from the address.

The approved studio replaces all five earlier workbench prototypes. Its pages take
props; pure mappers in `packages/admin-shell/src/workbench/app/` turn polled facts
from `GET /api/studio` into those props. `mountStudio` from
`@buffcore/admin-shell/workbench` is bundled into the CLI's `dist/ui/page.js` at
build time, or from source when running in the checkout.

## The built doors

- The header is one row: the mark on a soft tile with "Studio" above the product's name (the name alone on a phone), the development level as a quiet pill, a settings gear, light or dark, and the panel. The mark ships with the CLI and is served beside the fonts (`workbenchApi.mark`), asked for with no referrer. The pill shows the level in effect with its icon (the icon alone on a phone, the name kept for a screen reader) and opens a menu: the four levels, each with one plain line, the one in effect marked "On now", and a foot that says going live and money always wait for the person, with More options for the level's full sheet (the saved and effective levels, Skip permission prompts, the reasons). On a phone the menu is a sheet from the bottom. The gear holds the level, this computer's pages (Agents, Test devices, Dev server) and Help when there is one. A branch other than main shows as a chip.
- The heart, after the panel button, only in the local studio: a small panel with the star (Star on GitHub opens the repository from `@buffcore/cli`'s `repository` field, or Already did; no live count) and the builders' letter (an email field filled from `git config user.email`; nothing is sent until Subscribe, then the local `ape` server posts `{ email, source, locale }` to `<home>/api/letter`, never the page). Each line goes once done (the letter's reads "Check your email" until the panel closes), and with both done the heart hides for good. Its one nudge is a dot after the app first opens in the preview, gone once the panel is opened. The answers live in `community.json` in `ape`'s config folder, shared with `ape letter <email> | no` and `ape star done | no`. The home is `@buffcore/cli`'s `homepage`; `APE_COMMUNITY_URL` overrides it, and set empty it hides the heart.
- The flag, beside the heart, opens a problem report: everything that would go is on the sheet before Send, each detail line removable, every byte cleaned by the local `ape` server, which alone sends it to `<home>/api/report`; `ape report draft` and `ape report send <id>` (`--without <key>`) do the same in the terminal. The body's `details` is an object, each kept line's key to its cleaned text, as the home reads it. Servers and database read `not checked`: nothing probes them. The cleaner masks env values, values under secret-named keys, token shapes and home folders, failing closed; it reduces the risk; the guarantee is the person's review: the sheet and `ape report draft` show the exact bytes that go: the shown draft is the sent body for ordinary text; a second cleaning pass never adds anything, and a saved draft changed since is sent nothing. Known limits it does not catch: secrets in prose, unquoted multi-word values, bare tokens under 32 characters with no known prefix, wrapped, base64'd or under-6-character env values, double-encoded forms, `curl -u` and `mysql -p` arguments, a second cookie with a plain name, XML attributes, tokens in a link's path, `/root` homes, `(at)` and IP-literal emails, lowercase or four-dash PEM blocks, `\u`-escaped keys, homes and emails, an env URL's password alone, and a reply address equal to a `.env` value (refused, though it is the person's own). A draft stores the sha256 of the exact body it shows; every door sends those bytes or nothing. A process running as the same user that rewrites a saved draft and its hash is outside that guarantee (it could edit `community.json` as well).
- The rail lists the product's places, or the loop's step names (a step's hint shows only while its turn writes), with one line saying what the shield marks; its foot is the default agent and whether it is working.
- An unavailable control keeps a small "why" beside it: its reason opens in place by pointer or keyboard, and always describes the control for screen readers.
- Brief, Plan, Brand, Journeys and Structure read the product's loop files. Brand approval follows the development level.
- A fresh product (an empty Brief and chats known to be none; unreadable chats are not fresh) opens on the start page. Its idea and any changed name start the Brief chat. The involvement choice uses the studio's level settings.
- Brief reads Markdown as plain words, keeping list items together across wrapped lines.
  Journeys reads each Core paths row's arrow-separated Steps; older facts without steps stay valid.
  Plan facts may include `journeys[].steps`, a map from journey names to their step lists.
  Planning pages use the same agent display names as Agents.
  Plan lists its milestones, the current one open, each with how many of its changes are merged; a change is one line that opens its detail. An empty plan says so and names the next step.
- Brand's cards show each starter direction's name, voice and sample line on the app's preview scene.
  The applied product's chosen direction is DESIGN.md's standalone Direction name (`themeDirection`).
  manifest.json names the product and its provenance; theme.ts supplies the base preset.
  Brand labels the base and chosen direction separately.
  The live preview URL is supplied when the app responds (`stack.answers.app`); empty cards point to Dev server to start it, and voice lists render separate accessible list items from the design contract.
- The Brief's Not this project card reads `plan/not-this.md` even when the Brief is empty. Adding a line asks the Brief chat to edit the file, which the Brief's Save owns. The plan fact `notThis` carries up to 50 bullets of 300 characters with comments stripped, or null without the file. Every chat turn's step context quotes up to 20 lines and tells the agent to quote a conflicting line and ask.
- The Plan's Extensions card reads `plan/extensions.md`: one line per capability, `- <kind>: <name> - <why>`, the kind one of `use`, `improve`, `build to share`, `request`, `product only`, and `(extra: <cost>)` ending a line built to share. The plan fact `extensions` carries the lines with a known kind (100 at most); the card groups them by kind with each group's count and the extra cost of building to share. `ape change` names, by its line number, each top-level bullet whose word before the colon is a kind or a typo of one (one edit from a kind of four letters or fewer, two from a longer one) but is not a known kind or not in the form; other bullets (`- note: …`) and nested points are prose; the Plan's Save owns the file.
- Setup's Where it runs shows Web fixed on and switches iOS and Android with the run ids `enable:<ios|android>:<id>` and `disable:<ios|android>`, which run `ape enable <platform> --id <id> --json` and `ape disable <platform> --json`, never with `--force`. The store ID sheet suggests an ID from a domain typed in Release. The `platforms` fact reads a literal list from `buffcore.config.ts` or shows Unknown, with IDs from `app.json` flagged as placeholders while they start with `com.example.`. A run refusal (its output's first line or the JSON `error`) appears under its switch; any other failed answer shows a plain failure sentence.
- Brand shows the uploaded app icon or draws a placeholder in the chosen direction's colour. You can upload a PNG or ask the Brand chat to make one. The file `design/app-icon.png` must be 1024 by 1024 and at most 1 MB. Brand's Save owns it with the rest of `design/` and the brand fingerprint stays independent. `POST /api/brand/icon` (right `build`) checks the base64 PNG and writes it atomically to the working copy, refusing a link in `design/` or at the file with a plain sentence. The hosted save question comes at Brand's Save. The studio state carries `appIcon`, the size and fingerprint of a valid regular PNG, null otherwise, never its bytes. The studio fetches the PNG from `GET /api/brand/icon` (right `read:runs`, never cached) only when the fingerprint changes, and keeps nothing else of it; while that read is pending or failed the card shows no placeholder.
- The rail leaves a step un-checked while any of its loop chats runs, and while every
  one of them has failed; a chat on the step that ended well frees it. Its next button waits too.
- Brand's Start from this one sends the direction to its chat to apply it. The page says it is
  being applied and keeps Approve off until the `theme` plan fact, read as text from
  `design/theme.ts`, matches the picked starter direction.
- Empty briefs show no saved or authored claim; Brief, Plan, Journeys and Structure wait for content before Next.
- Structure follows Journeys, before Prototype; the other loop steps keep their names and order.
  It asks about sections, priority, audiences and first screens, with a draft from journeys to
  correct in planning chat. `plan/structure.md` is one table and short notes for nested screens,
  return targets, phone and wide screens. Under each question, "Your app, in plain words" shows the answer
  drawn from the file's rows, or "Answer this in the chat". A row whose first screen a planned change adds
  (`/billing (planned, C-020)`, listed in that change's screens) shows "planned, C-020" until the route exists.
  Its card, save and Next gate use `step-state.ts`.
  Missing files stay not started; malformed files name their problem without hiding the plan.
  Structure is navigation intent, never a grant of access or invented past approval.
  Autopilot saves it as an ordinary plan step, without an approval or signature; a reader refusal asks for help with the same words.
- The loop's next steps send the button's exact words to the destination page's chat,
  then open that page. Starting the build opens a coding chat for the approved change.
- The studio commits a step's files when the person saves, on `main` after loop chats finish.
  Every step uses the same file review: its own artifacts start selected, other safe changed files stay
  available unticked. Prototype starts with all safe working-tree changes against HEAD selected,
  including added, modified and deleted sources, stores, components and data anywhere in the product;
  it has no folder allow-list. Untracked files under an earlier snapshot stay marked and unticked. The planning
  readers, default selection and per-step cleanliness share the step artifact paths in the workbench contract; planning's denied
  paths stay outside its defaults. Autopilot keeps its artifact and screen-inventory defaults.
  Prototype omits secrets, scratch paths, dependencies, build output and linked paths using the save's
  existing secret and path checks. The collapsed, scrollable list shows each proposed path's status,
  100 files at a time, with the remaining count and buttons to reach every file and untick any of them.
  One click saves (0.8.42): a planning step's own unsaved files, and the Prototype step's unsaved source, list themselves with the step's files ticked, and one Save sends the server's fingerprint of the list shown. A changed tick first asks the fingerprint of the new list (Save waits for it); when the files changed since, the server answers with the new list, shown as "This changed since you looked", and one more Save commits it. A check that changed the staged files hands back the old fingerprint, so the studio asks the new list's own. Brand has no unsaved-files signal in the poll, so its page asks the server for its list once when it opens, and again when its files change (a new brand fingerprint or a finished turn); a list offering none of Brand's files counts as saved. A change in its own checkout lists its files on the first Save. Other files stay outside the save. Commit subjects name the step and selected file count.
  A step reads as saved only while none of its own files is unsaved; protected or secret step edits keep it unsaved, and an empty list offers Reload file list. A failed check or save keeps the selection.
  Protected paths from the committed policy are omitted and refused (with no `agents.protected`, the config and the files ape writes; a list the studio cannot read refuses the save); secret and linked paths are refused. Review also binds the selected index entries. Product hooks are
  trusted and run against an isolated index. A staged-tree change is refused before main moves;
  working edits left outside a committed save are reported honestly. Refusals name a safe file when known and offer retry. Hosted saves use the viewer's Git identity; local saves use Git's user.
  Git calls stop after two minutes.
  The step's save warning wraps long file paths and places its action below the content on a phone.
  If a commit succeeds but refreshing the index fails, the studio names the commit and saved files,
  explains how to refresh only those paths, and waits before recording a version.
  `/api/save` requires `build`, is not an MCP tool, and adds no agent permission. Its expected refusals
  and previews return HTTP 200 with `ok: false`, so the studio's action transport keeps their detail.
  `detail` is only the save's own reason; the changed files it left out come apart in `other`, and each screen words them itself.
  The real index follows the commit before post-commit runs, then is checked again for the reply, so new files in the temporary index no longer appear as staged deletions during slow post-commit checks. When a reply carries a commit that is not a plain save (a repository check left working files changed, or the commit could not be compared with them), the real index still moves to that commit by one rule: a path with nothing staged, or staged exactly as reviewed, follows the commit; any other staging is the person's own work and stays (also staging made while a check ran), in a product in a subfolder too, so the file list shows only what is really left; if Git cannot move the index, the detail names the `git reset HEAD --` to run, in the product's folder, and says so when it could not read the index. The page says "A commit exists, but it is not confirmed as saved"; Reload file list re-reads it, an empty list settles Brief, Plan and Journeys once their own files are clean (other steps start a fresh page, never Saved by that alone, even after a refused or failed reload), and the next step (Record, or Brand's approval) then needs its own saved reply.
  The save's commit is the one it moved main to, or one a `post-commit` hook amended with the same parent and files. When HEAD is anything else (a hook committed on top of the save's commit, or moved HEAD), the save answers that its commit could not be confirmed; the index may already have followed the reviewed commit before that hook ran. The message names the step to finish: in the product's folder, `git reset HEAD --` with the saved paths (it changes only staging; committing from a terminal before it could undo the save), then reload the file list and save again if it still lists them. For a prototype approval, `git checkout HEAD --` with the record's path instead: if the record then shows the approval, it is saved; otherwise approve again.
- Prototype is a workspace. Above it, the recorded versions, check status, Compare and Approve. **One press of Approve does the rest:** it saves the agent's files, checks every screen, records the version and approves it, each step when the one before has settled, and says in the bar which step it is on (`app/usePrototypeApproveAll.ts`). It stops, saying why in words, on failed checks (their problems show below), an app that isn't running, a checkout of the change's own, or a step that changed nothing; pressing again starts over. A version picked by hand is approved as it is. The save, snapshot and record panels wait under a closed Details fold below, for a fix by hand. Its bar chooses what you look at (Customer app or Console; Mobile, Tablet or Desktop, with Rotate for a tablet) and what a click does (Select, Comment, Draw, Area; marking draws over the device, `useWorkspaceStage()` in `loop/workspace-state.tsx`). On the left, Journeys (the plan's, by who does them and in which app, joined to the ones the running app plays; the open one lists its steps to jump to) and Screens, with the sample data and sign-in help at the foot; sign-in help offers Open app in new tab. In the middle, the app in its device, zoomed to fit, with a line saying what you see and the step bar (Back, the step, Play, Next) under it. The console is a second frame at the stack's admin address, loaded once shown and kept: switching keeps each one's step and reloads neither; its journeys are followed by hand. The rail folds to its icons on this page. The workspace and its console frame stay in the page while the app starts, stops or is refused; only the app's slot changes. Play stops on any switch of app, journey or device. A phone shows a phone's app edge to edge (a tablet or desktop in its bezel, zoomed to fit), the device choice as icons, and a bar at its foot: Journeys (a sheet), Back, the step, Next and Changes (the agent's tab); on a touch screen the Comment hint says tap. Escape and choosing an action return keyboard focus to the panel's opener. Tabbing out of Compare closes it and keeps focus at the new control. The agent's technical references are under Details. A silent app port points to Dev server. A missing home can prepare a design request for the person to send. Below the preview, the unsaved source's file list and its one Save commit the chosen files, Take snapshot checks the saved source, and Record waits for its passing proof. The [prototype connection](PROTOTYPE.md) describes readiness and framing.
  Long file paths and report rows wrap within the page; wide tables scroll inside their own box and previews stack when narrow.
  Saved source refreshes after a reviewed save without a page reload. An empty source read says nothing is recorded yet; a failed read shows a fixed translated sentence, never raw errors. Slow or failed reads leave the preview open, and the controls that need the source show that it is unavailable. Polling and hiding the pane preserve the playing journey and step. The preview's heartbeat checks whether the app is still responding.
  The chat panel renders only while shown. It opens with the latest 200 messages, and Show earlier adds another page.
  Pending step data uses the studio's existing loading state.
  The [capture pipeline](../packages/cli/src/commands/ui/snapshot-problems.ts) strips controls and all default-ignorable/format characters (including selectors and Hangul fillers), normalizes Unicode and percent encodings, hides whole overlapping, adjacent and wrapped secrets, then parses and validates findings before counting and capping them. Only branded `SafeDiagnostics` (findings, count, safe scene context and check tails, and closed sentence/notice keys) leaves capture; runs, prerequisite checks, merge checks, lock refusals, saved evidence and Autopilot messages retain no raw diagnostic text. Invalid snapshot locks use one translated sentence. Merge locks name the repository-owned `.git/ape-merge.lock` without its host prefix and distinguish a deploying release. Failed change checks retain each command name and its separately redacted, validated tail; successful checks retain the deferred-snapshot notice. Successful comparison data preserves optional fields. CLI snapshot and compare errors in both text and JSON also pass through capture. Progress carries scene counts only; the CLI emits translated counted progress instead of scene output. Hosts reading runner results directly use the workbench exports `runView()` or `visibleRuns()` for the existing display fields. MCP remains an agent door with its existing output. Hidden values are redacted by exact and NFKC match; a value deliberately broken up with C1 control characters (U+009B) or combining marks, or written with look-alikes such as the dotless i, may remain in diagnostics.
  Failed snapshots show only redacted `path:line  message` findings (20 at most), the full usable count and “and N more” when capped, with the existing retry. Paths are product-relative; outside paths become file names and package-internal paths are omitted. A message with a drive prefix, a scheme followed by a value, a tilde or a stack frame becomes a short translated notice while its location stays. Rendered checks point at their scene declaration in `prototype/scenes.ts` (line 1 when unavailable), or `design/theme.ts:1` for theme checks. The snapshot reply and failed snapshot/compare runs in `/api/state` and `/api/studio` carry optional `problems` (`path`, `line`, `message`), `problemCount` and a short translated `output` sentence; state reads only project the captured diagnostics into these compatibility fields, including post-merge evidence. Older replies without findings remain valid. If no usable findings exist, the page shows one translated sentence, including with an older server's unstructured reply.
  Snapshot reads carry optional `progress` (`done`, `total` when known), counted from the CLI's existing scene output, and `result` (`scenes`) after a successful exit and validated report. The existing polling shows progress, then the result above the save-files instruction; saving and recording remain separate. A report's timestamp precedes artifact publication, cleanup and child close, which the result waits for; a running, stopped or failed run never borrows a passing result from the previous snapshot.
  The server uses the CLI's source rule: the full passing snapshot must name HEAD or an ancestor, with net differences confined to a version's own records (the set Approve accepts: `docs/PROTOTYPE.md`, Record a version). Saving the snapshot files enables Record; any other changed file makes the proof stale, names up to three of them and points at Take snapshot. The reply's optional `recordable` field controls Record; an older reply without it leaves Record disabled. After the new snapshot files are saved, the proof and fingerprints are rechecked before the version is written.
  A snapshot taken over unsaved work is for looking only: its report says `dirty: true`, and Record (and the `recordable` field) refuses it with one sentence, so save first and take the snapshot again. Record then derives the design hash and sample data again from a clean copy of the saved commit (its own bytes, never the working tree, workspace packages included; anything else under `node_modules` is trusted as installed, whoever wrote it) and refuses a difference, or a commit whose paths are not the same files on every disk (two that differ only in case, say); `recordable` runs only the cheap checks. The commit's code runs in a separate process, not a sandbox: it has the person's own rights (only PATH and SYSTEMROOT, a one-minute deadline, an output cap), so it can write wherever they can, the installed packages included, and a process it starts can outlive it ([PROTOTYPE.md](PROTOTYPE.md) has the copy's rules). Not proved: Record does not render again, so screenshots made on purpose from uncommitted code under a hand-edited report are not caught, nor are files read with `fs` outside the copy (the real checkout included), modules a Worker thread loads, what the installed packages do, or committed code that deliberately answers Record differently.
  Record rechecks the files after a snapshot, an empty changed preview can reload them, submodules keep their gitlinks, and a commit error rechecks HEAD before reporting its result.
  Take snapshot uses `POST /api/prototype/snapshot { action: 'read' | 'start' | 'stop', change, source? }`, own-only with `build`; `createUiServer`'s `snapshotLimits` (`{ timeoutMs, maxOutputBytes }`, by default 30 minutes and 2 MiB) bounds a run, and closing the server stops it.
  The Prototype page records only on main, and snapshots a change kept in its own checkout there: Take snapshot starts that checkout's own servers (no stack of main's is needed), on the runner id `snapshot:<change>` beside main's `snapshot`, one run per change, and the reply carries no port or address. Save then commits, on the change's branch in that checkout, only the three files of that run's folder (`report.json`, `data.json`, `design.json`), after rechecking that they are the bytes the run ended with, that the proof names this checkout and that every screenshot matches the report's hashes; if anything differs it saves nothing and says to take the snapshot again. A scene the report says was drawn on a stand-in API (`result.withoutApi`) is labelled "drawn without an API" beside the "reused from" labels. Record stays disabled there: in the studio's coding checkout (`.ape/worktrees/<change>`) the change is built from its prototype approved on main, and in any other checkout the panel gives the one terminal step, `pnpm ape prototype version`.
  A refused save never starts recording. A version needs an unchanged checkout; its refusal names the files to save or set aside. Comments name a
  screen, journey step and area and go to the design chat.
- The rail shows all nine steps; Live stays disabled until built. Build opens Work,
  including its prototype prerequisites before work facts arrive.
  The next unfinished, available step has a Next accessible name and tooltip (Siguiente in Spanish).
  Prototype completion uses the latest version's bound approval, as Build does; the label, ticks and seals share that completion fact even while the rail stage stays at Prototype.
  The highlighted step number and `aria-current="step"` follow the page open in the address.
  Build's Changes card says when no changes exist yet.
- Work shows plan titles as a list, by milestone, by journey or as a board, with worktrees and clashes.
  The board is read-only: a column per state (Planned, Next up, Building, Checking, Waiting for you, and Done as a count) and a swim lane per milestone or journey, or none; a phone shows one column at a time. Checks run before
  and after each merge, whether started by a person or Autopilot.
  **Cleaning up.** When the studio starts and after each merge that goes through (a person's or Autopilot's), it sweeps `.ape/worktrees/`: a change worktree whose branch tip main brought in by a merge, with nothing uncommitted (untracked files count) and that no studio turn (running, or recorded as holding it) and no process holds, is removed under the merge lock with the safe removal below; its branch stays. A process holds a folder when its command line names it, or (Linux, macOS) it works inside it; Windows gives only command lines. A process table that cannot be read keeps every worktree. A new branch still at main's tip is not merged, so a fresh worktree stays. Work's Worktrees list says why a merged one was kept (in use, or it could not be removed), and Other worktrees lists, read-only, the linked worktrees that are no change's (a builder's, say); `ape worktrees clean` removes those ([AI_NATIVE.md](AI_NATIVE.md)).
  Every merge (the Merge button, Autopilot, a host's, `ape change merge`) holds a change that touches a protected path or lowers a coverage floor, before the branch's checks run, by the list in main's committed `buffcore.config.ts` read as text (with no `agents.protected`, the config and the files ape writes), never by the branch's copy or its hooks; a missing or unreadable list holds every merge.
  A local Autopilot merge starts after the saved successful end of a coding, tests or fixes turn. It checks the latest branch tip and the resulting merge commit. It rechecks the temporary checkout's HEAD and removes that checkout before publishing. The Git transaction verifies the branch tip and main before it moves main. A failed cleanup holds the merge. On the next merge, the studio and `ape change merge` can remove a dead owner's checkout recorded in the merge lock. Its commit subject uses the change ID and up to 100 characters of the title on one line, for example `Merge C-001: Add notes`.
  When main’s checkout has unsaved files, Autopilot names them and retries on a save or finished turn, asking for help if that event still finds unsaved files after 30 seconds.
  A successful coding, tests or fixes turn in Autopilot saves pending files on its own change branch before merge checks. At other levels, after a failure or stop, or when Save is held, the turn shows the file count and offers Save in Work chat. A held path stops the whole save. Studio scratch files, snapshot leftovers and untracked ignored files stay out of the save and the count. Save holds any changed tracked file matched by an ignore rule.
  When a merge's checks fail, the refusal says which step stopped: a closed reason (`failure.kind`: `check`, `start`, `timeout` or `changed`), the failing check's name and exit code (a check, or the whole check run, that a signal stopped, such as out of memory or a person, says so instead: `failure.signal` from a closed list of names, `failure.seconds`, and "stopped (SIGKILL) after N minutes"; the check JSON of `ape change --check --json` gains optional `signal` and `seconds`, only on a check a signal stopped; a shell's exit code 128+n for a listed signal n reads as that signal, so a check that itself exits 137 reads as killed), and `failure.tail`, the free-text field of a merge result: the last lines of the output (at most 30 lines of 300 characters and 4 KB), redacted as plain text (never read as JSON) with the settings the checks and the primary checkout hold and with the repository's free-text scrubber, control characters and ANSI removed; if those settings cannot be read, no output is shown. `ape change merge` shows it under "What failed:" and `--json` carries `failure`; the studio's notice shows the fixed sentence and the tail's last line (at most 160 characters), and the route's answer carries the whole `failure.tail` (a block that shows it needs an approved prototype); a hosted studio's answer carries it to the viewer through the platform's proxy, and a host merge delegate never receives it. When turbo itself named the failed tasks in the failing check's output (its `Failed:` summary, or its `package#task: … command … exited (N)` lines when the run was cut short), the sentence lists them (the first eight, then a count) and `failure.tasks` carries them, so the tail is not the only text taken from the output; no task is guessed from anything else, and a name that the tail's redaction would change is left out. **The log.** The failing check's whole output is also kept in one local file, `.ape/logs/merge-failed-<change>.log` in the main checkout's product folder (so it outlives the temporary merge checkout), written by the same writer as the snapshot's failed-run log (never through a link or a junction; the folder ignores itself in git): the sentence and `failure.log` name it, in the CLI, `--json` and the studio's notice. It is redacted as the tail is, over all of it, with paths made relative or hidden; it holds the last 256,000 characters at most (it says when the start is gone) and keeps no line over 2,000 characters, which bounds the time its redaction holds the studio to under a second. A coding agent's container mounts the repository, so agents can read `.ape/logs`, which holds redacted output only. The next failure of that change replaces it and a check that passes removes it. When the output cannot be redacted no log is written and the sentence says so (`failure.noLog`); a log that cannot be written leaves the refusal as it would be without one. Only a merge that is told why writes one, so Autopilot writes none. To cut one check's output out of the run, `ape change --check --json` writes a `[ape check N] $ command` line on stderr before each check. The whole tail is in no run record or chat; the studio keeps only a refusal's one-line notice (the sentence and the tail's last line, at most 160 characters) in its local record under `.git` (never in git) so a page that reloaded shows it: one per change, replaced by the next merge, removed when a merge goes through, and shown as "ended without an answer (the studio stopped)" when the studio stopped mid-merge, in both cases only while the branch is still at the merged head and main does not hold it. The merge lock (`.git/ape-merge.lock`) names its owner (the change id on line 1, then the owner process, its wall-clock start time, computer, platform and, on Linux, pid namespace, start ticks and boot id): a lock whose owner is on this same computer, platform and namespace and is proven gone (no such process, or the pid now started at another time: on Linux by the exact start ticks and boot id, elsewhere by a start time over a minute apart) is taken over by the next merge, and any other lock is left for a person. Line 3 records the temporary checkout's name when one was created. If that checkout cannot be removed, its lock stays. A closed connection no longer stops a merge: only the studio closing does, and a second Merge click for a change that is merging starts no second merge. Autopilot never receives `failure` for a failed check and keeps its typed diagnostics; only a merge refused for changed files gets the new sentence there, never the tail). The platform must not log a route answer's `failure.tail`, `failure.tasks` or the refusal's sentence (`detail`, which lists the tasks). The redaction hides the settings' values as written, common token shapes and labelled names (`NAME=value`); it does not hide every secret (a quoted value with spaces, `--password x` or a secret split across the 8 KB cut can show). These limits apply to the log too, and neither the tail nor the log decodes `\x..`, `\u{..}`, `%..`, HTML entities or base64 of a value (`\uXXXX` and `\/` are decoded only to find the settings' values). The merged commit's checks run in a temporary checkout of Git alone inside `.git`. When its lockfile is main's, nothing is installed and the checkout is given links to main's installed packages instead (no package manager runs; between half a second and two seconds for 25 workspace projects, depending on the machine's load): each project of the lockfile gets its own `node_modules` folder, a real folder made only where the project has none (a folder or a link there is left as it is), whose entries are links to main's installed ones, except that a link to one of main's own workspace packages points at the checkout's copy of that package, so a check reads the merged code. Nothing is made unless every project folder is the checkout's own (a project that is a link, or under one from the checkout's root down, or whose path has `..` or is absolute, leaves all of them out and the checks run as before), so no link or folder is made outside the checkout or in main; a link whose target is gone is left out, and removal takes each link as itself. When main is not installed, or a package main lacks is needed, a check fails or the checker cannot start, and a missing package (a bare package name, not a path) gets a fixed sentence: a person can merge it at a terminal with git, then run `pnpm install`. The values a script's package manager exports from the committed `package.json` (`npm_package_*`, but not `npm_package_config_*`, which can come from an `.npmrc` or the environment) are public in the failure text's redaction, so a name such as `module` (`npm_package_type`) is not hidden in a package name; `npm_config_*` and every `.env` value stay hidden.
  **What this does not stop yet.** ape's git still reads the repository's own `.git/config` (and a `config.worktree`): a filter, a merge driver or a `core.worktree` written there runs, or points ape's git elsewhere, in ape's merges and catch-ups on this computer. An agent that can write `.git` (the agents' container, `ape agents run`, mounts it writable; a turn on this computer runs as the person) can also move main before a merge, and the merge then starts from that main. A change's done-when checks run on this computer, in its worktree and in the merge's checkout, which share the product's `.git`, so a check can move main itself (the merge then refuses, saying main moved). These close only with a git store of each change's own and contained checks (planned; [AI_NATIVE.md](AI_NATIVE.md#limits-for-coding-agents)).
  What it stops: ape's git in a change's worktree (creating it, its status, its authority reads, a catch-up), in the merge's own checkout, and in the studio's reads of the product folder (the snapshot report's status, loop approvals) runs none of that checkout's hooks, no signing program, no global attributes file, no fsmonitor or untracked cache, no `diff.relative`, and none of the caller's `GIT_*` settings. Hooks and the attributes file point at a path where nothing can exist: `/dev/null` on POSIX; on Windows a path under this Node's own executable, since Git for Windows reads `/dev/null` as a folder on the current drive that any account may create. One helper does this, `safe-git.ts`; a test in `pnpm verify` scans every package's source for git named in code (a pattern scan over a small lexer's code and strings, not a proof) and fails on a file outside its lists, and on a pinned file that writes or refreshes the index, moves a ref or runs a hook without saying why. A product's own merge hooks (`pre-merge-commit`, `post-merge`, `post-checkout`) therefore no longer run on ape's merges. ape's merge and catch-up commits are now unsigned even when the person's config asks for signing, so a git host that requires signed commits on main refuses them, and merges no longer read the global attributes file (`core.attributesFile`). Main moves only by a compare-and-swap from the commit every check read; a main that moved during the merge fails it as moved, never as busy or uncommitted work.
  The Save still runs the product's commit and reference hooks, from the folder `core.hooksPath` names in the product's checkout, after a check (`save-hooks.ts`, whose table this is). A hook-named file (in any case) at that folder's top that differs from the last commit (changed, deleted, new, or hidden by a `.gitignore` or `info/exclude` line), or a committed file in the folder that changed or is gone (a helper a hook sources), stops the Save before any hook runs, naming the files: commit or discard them, then save again. "Differs" is a fresh hash of each file against the last commit, never git's stat cache, so a same-size edit with its time put back still stops it. Other files there (`.DS_Store`, husky 6–8's ignored `_/` folder) are ignored. So husky 6–8 (`core.hooksPath=.husky`, its hooks committed) saves as before, though the `_/husky.sh` each hook sources is not checked; husky 9 (`core.hooksPath=.husky/_`, generated, ignored hook-named files) stops every Save, naming them; `ape create` sets a committed `.githooks`. Not checked: hooks in `.git/hooks` (no `core.hooksPath`) or elsewhere under `.git`, since whoever can write there can write `.git/config` too, whose filters the Save's git runs anyway, and refusing would stop every product whose hook tool installs there; and a folder outside the checkout. Not covered either: a new helper a committed hook sources, what the hooks run from the working tree (the template's `pre-commit` runs `scripts/check-secrets.mjs` and Biome, which a turn can edit), and a write after the check by a turn still running. ape's settings above also reach the Save's staging and its hooks' own git: no `post-index-change` hook, no signing by config, no global attributes file. Its config reads (the hooks folder, signing) skip ape's settings but not the scrubbed environment, so a `GIT_CONFIG_GLOBAL` set there no longer reaches them; the Save signs with `-S` when the person's config says so.
  When the merged commit's `pnpm-lock.yaml` or `pnpm-workspace.yaml` differs from main's, the merge first installs its packages there (otherwise no package manager runs, and the checkout's `node_modules` links are made as above): `pnpm install --offline --frozen-lockfile --ignore-scripts --ignore-pnpmfile`, from this computer's store only, in the folder that holds the lockfile, with that folder as pnpm's project (`--dir`) and only workspace (never one above it), for at most 10 minutes; the merge's stop ends it. Before pnpm runs it refuses a `link:`, `file:` or `portal:` path, a `directory`, a lockfile importer or a workspace pattern that leaves the temporary checkout by its words (`..`, an absolute, drive, home or `%`-escaped path) or by its real path (through a link), except a `link:` main's committed lockfile has to the same folder from main's checkout (an `ape link` product), which is then pointed at main's folder; a commit that tracks any `node_modules` path (pnpm writes only there, in folders it makes); a dependency name that is not a plain name; any package that is neither a registry package exactly as main's committed lockfile has it (the same `packages` entry, resolved by integrity) nor a workspace, `link:` or `file:` folder inside the temporary checkout with a plain `package.json` (no `package.yaml` or `package.json5`) whose commands are plain names (`bin` as a string, the package name without its scope, or as an object; `directories.bin` refuses), so a new registry package, a tarball, or a git or URL package is not installed automatically: merge it at a terminal with git, then run `pnpm install`; it also refuses a `.npmrc` key off a closed list (`auto-install-peers`, `dedupe-peer-dependents`, `engine-strict`, `hoist`, `hoist-pattern`, `link-workspace-packages`, `node-linker`, `prefer-workspace-packages`, `public-hoist-pattern`, `resolution-mode`, `resolve-peers-from-workspace-root`, `save-exact`, `save-prefix`, `shamefully-hoist`, `strict-peer-dependencies`: no folder, store, registry, shell, hook or node version), a `pnpm-workspace.yaml` key but `packages`, `catalog` and `catalogs`, a `pnpm`, `packageManager` or `devEngines` field in the root `package.json` that is not main's, a patch file (`patchedDependencies` in the lockfile or any package's `package.json`) that is not main's byte for byte (no line-ending conversion: pnpm reads the bytes), is missing or a link, or names a path with `..`, an absolute, drive or home path, or a quoted name, each path read as pnpm reads it (pnpm applies a patch's paths with scripts off), and a lockfile with no plain `package.json` beside it (pnpm would take the nearest one above, main's). A refusal is `failure.kind` `installRefused` (`failure.name` `link`, `setting`, `patch`, `manifest` or `package`; for `package`, `failure.tail` is the first package that refused, bounded and redacted), `install` (pnpm failed, such as for a package this computer's store does not have; its error line is the tail) or `installTimeout`, each with a fixed sentence. Nothing the branch controls runs in the install (no scripts, no pnpmfile); the branch's code still runs on this computer in its done-when checks, with the person's own file access. A missing package when nothing was installed (a bare package name, not a path) gets a fixed sentence: a person can merge it at a terminal with git, then run `pnpm install`.
  Before the temporary checkout is deleted (`git worktree remove --force`), every link and junction in it is removed as itself, never through it, and a folder is entered only when its real path is its own, so the deletion never reaches a folder outside; when that fails, the merge refuses in a fixed sentence and leaves the folder in place. Removing a change worktree removes its links the same way first, then its untracked top `node_modules` through Node (never through a link), which reaches the long paths Git for Windows cannot delete, and leaves the rest to `git worktree remove`, which refuses a checkout with changes.
  A merge's clean-tree check sets aside the untracked files in the snapshot folders the Prototype save leaves behind on purpose (`prototype/snapshots/<commit>/` in the product root, any commit-named folder); any other untracked or changed file, and any file reached through a link or junction, still stops it.
  Milestones and Agents group the board locally. A clash's Run both anyway starts the
  second change's coding composer; Let it wait stays disabled because there is no queue.
  A merged change is Done and takes its checks from main's own proof (red only while main's checks fail now, nothing while that proof is unknown); a change in Building says nothing about progress it does not know, and only a change nobody has started says "Not started". Under "Waiting on you", each prototype version that waits for the person has its own Approve, the Prototype step's own button and route. A reply an agent offers sends a chat message and records no approval.
  The Prototype step's Approve button shows for the selected version when nothing is approved yet, and also for the newest saved version when an earlier one is approved: approving it replaces the earlier approval once the product's approval rule holds, with a person's rights as for a first approval (an agent and Autopilot cannot replace a person's; with a host approval authority, only a grant that holds and that people alone signed does). Until then the card says "v4 waits for 1 more signature; v2 stays approved." and v2 stays in force for a merge in the checkout (a host-approved merge needs the newest snapshot approved, so it waits for v4), while Work and the coding turn say "A newer version (v4) is recorded and waits for approval: 1 of 2 signed." once someone signed v4 (coding waits for the newest version, as it always did). Once the window of that round's own rule closes, the card shows no Approve and says only that the window for v4 closed and v2 stays approved. For an older saved version it says in a fixed sentence that this is an older version kept as history, naming the newest version and the approved one.
  Work names the selected change and current prototype version, routes missing or unapproved
  prototypes to that change's Prototype step, and enables coding only with approval
  matching the current version, commit and fingerprints;
  the server rechecks that artifact and the applicable approval rule immediately before launch
  (for tests and fixes chats too, the catch-up chat among them);
  changing selection clears coding drafts and cancels pending requests.
  A change whose header says `noScreens: true` (an extension or a backend change, never a design change; [PROCESS.md](PROCESS.md#a-change-with-no-screens)) has no prototype to approve: Work shows it ready to code with no version, and the server's coding approval accepts it with no prototype approval. Only the header as committed on main counts (the server reads main alone; the screen also needs the working file to agree): an unsaved edit or a header on a change branch does not, and a change that already has prototype versions keeps the gate. Autopilot's automatic save of a step that changes whether a change needs its prototype (the line, a second file for the change, or its prototype versions, read by the server's own reader on main and on the exact tree the save would commit) is held for a person to save, as is one whose trees cannot be read. Any other header (missing, unreadable, a symlink, doubled, or not exactly `true`) keeps the prototype gate. Merging such a change still waits for the merge approval that the product's `merge` rule or the hosted mode asks for; today that approval reads prototype signatures, so a no-screens change can be coded but not yet merged under an explicit `merge` rule or hosted (planned to change). Merge-side trust (a coding branch adding the line to another change, or adding screens to a no-screens change) is not checked yet; it is planned with that merge work.
  A failed studio read makes coding prerequisites unknown until a subsequent read succeeds.
  Prototype's Catch up merges main into the clean change worktree, without moving main
  or pushing. A half-merged or dirty checkout is refused. Conflicts abort the merge and
  open that change's fixes chat with a fixed instruction to merge main and resolve conflicts.
  Only the studio's refusal shows filenames: quoted, without control characters or line
  separators, with at most ten names and a count of the rest. Filenames never become chat messages.
- An unbuilt control on a served page is disabled and explains why, one tap away.
  Live says it is not built, never claims readiness and names a release right only when the
  server reports it missing. The two agent policies are read only: validating with the same agent
  that coded is only warned about (by `ape who` and the Agents page), never refused, and the default agent's takeover is built in.
- Agents reads the installed CLIs and the product's assignments and level.
  Each chat turn starts with its current loop step, its next step when there is one, and a bounded
  summary of saved brief sections, milestones and journeys, read fresh only from `plan/brief.md`,
  `plan/roadmap.md` and `plan/journeys.md` (unknown when missing or unfinished), never from chat,
  comments, brand or code.
  Turn prompts and Autopilot use main's committed `plan/agents.md`, limited by any less autonomous
  level in main's working copy. Choosing a level saves only that file on main as the person;
  downgrades apply immediately and upgrades wait for the commit. The level chooser separates the
  selection, saved level and effective level: the saved and effective levels are the server's
  (`committedLevel` and `effectiveLevel` in the studio's state, read together on every poll without
  blocking the server), never worked out from the working copy, so a reset of main shows at the next read.
  A server that does not report them, a viewer without `read:agents` and a failed read all leave the level
  in effect unknown, with no level selected (the working copy alone never selects one); the pages then show no
  agent seal and no Autopilot door. The pill then says "Reading…", and its menu says in one sentence that
  the studio couldn't load which level is on (or, when the page holds a pick, that it couldn't load whether
  that pick is on), with Reload the page, and marks no level "On now". The page
  keeps only the answer of the last save, never a level: in flight, refused or partial, with the server's
  own words under the sheet's status and the menu's, a dot on the level pill when refused or partial, and the
  whole cue in the pill's name and tooltip. That
  answer lasts until the next save or until a successful read shows main moved on from it (a refusal once
  main holds the choice or leaves the level it held beside the refusal, a partial save once main no longer
  holds the choice); the working copy and a failed read never end it, and a dropped answer never returns.
  When the read right after a refused save fails, the refusal is measured from the last level the page
  read, so a commit in between ends it at the next read.
  The timing line compares the choice with the saved level, by one autonomy order (lead, guide, review, auto): at or below
  it applies at once, above it waits for the commit, and "the saved level stays in effect" shows only while
  it is. A commit with failed index cleanup is shown as saved with a
  warning. The save includes all unsaved changes in `plan/agents.md` and requires the viewer's
  `settings` right.
  For a host-gated level save, the proposed `plan/agents.md` is staged in a temporary work tree to hash its filtered bytes, and a staging failure there or a save tree that differs from the host-approved bytes refuses the save before any commit.
  Missing or damaged settings
  mean You drive. Autopilot chooses pre-production options and explains them; You drive proposes
  each step and waits, with Choose for me for one choice; Review completes one step before asking
  for approval; Lead drafts only on request. A plan approval (the assistant's approved plans) is a person's at every level;
  an agent-signed plan record does not hold. Release, deploy, money and production actions always
  wait for the person. After a successful Autopilot turn, the studio saves that step. It signs
  brand and prototype choices with the actual agent and the sender's identity and rights.
  The studio saves a prototype snapshot before recording and approving its version.
  Claude, Codex and OpenCode deny file-tool edits to `plan/agents.md` in every work.
  Brand and prototype signatures can record the choosing agent atomically; ordinary person
  signatures keep their existing form. The chat route carries the server-derived viewer, their
  rights and the hosted/local flag to completion, outside the saved chat and prompt.
  Saved choices say “Chosen by the agent for you”, offer Change, and reopen on their step and
  prototype screen. A person's replacement approval keeps the original person-only rules.
  Finished changes merge through the same checks before and after merging as the person's button.
  Automatic merges additionally hold `plan/agents.md`, any `buffcore.config.ts`, generated agent
  settings and the protected paths read from main's committed configuration. Computed or unreadable
  protection, unknown checks and missing rights ask the person. An automatic merge shows its exact
  `git revert -m 1 <commit>` command to copy; the studio has no revert door.
  On Windows, Codex shows **Needs setup** until its own `config.toml` confirms
  `[windows] sandbox = "elevated"` (also recognized as `windows.sandbox = "elevated"`).
  The studio reads only that configuration under `CODEX_HOME` or `~/.codex`, never sign-in files.
  Missing, unreadable or unrecognized settings stay **Needs setup**. Agents lists each
  agent with its state; How to install and How to sign in open a short sheet (the command, sign
  in, come back) whose Check again reruns the existing CLI probes without changing saved
  choices, and closes once the agent is ready. A desktop app alone is not enough: the studio uses
  the CLI. WSL must be checked from a studio opened there. Agents explains the
  one-time [elevated sandbox setup](https://developers.openai.com/codex/windows), approved by
  an administrator, or running both the studio and Codex inside WSL. Codex is not offered
  for new work until setup is confirmed; saved choices remain visible with a setup note.
  Rate-limit failures include a reset time when the CLI supplies one, preferring structured
  fields and formatting the date and time through `Intl` in the studio's language.
  Sign in and How to install show terminal instructions only: `claude` then `/login`,
  `codex login`, or `opencode auth login`; install uses each CLI's npm package.
  BuffCore never runs these commands or signs anyone in.
- Dev server starts and stops the stack, applies migrations and loads seed scenarios.
  Answering dev ports without this studio's child read “Running from an earlier start”;
  Stop uses this checkout's `ape stop`, with its ownership checks. Start rechecks the ports
  and names any held ones. Local dev probes count an answer from either IPv4 or IPv6 loopback.
  Docker reads this product's Compose containers at most every
  ten seconds: up, down or Unknown if it cannot answer. Migrations and sample data with
  no result in this studio read “Not run from the studio”.
- Devices runs `ape build web|android|ios`; device discovery and a phone LAN address
  are unknown.
- Release runs `ape deploy <destination>` with the same SSH destination and address
  fields as the earlier page. Every prerequisite is visible, failed proof appears first,
  and edits require a fresh form review. The state carries one optional read-only
  `release` fact (main's commit, its snapshot proof and whether one is required), read
  from FU28's evidence on each poll; proof for another commit reads unknown. Without a
  prototype, no proof is required and the rows read "not required". An older server
  without the fact reads the checks as unknown and points to `ape deploy`. The page's
  "ready" is a display: the server's release path keeps its own refusal.
  Approve and release first signs a `release` approval for the current Git commit,
  using the hosted viewer or local `git user.email`, then deploys only if the rule holds.
  `plan/approvals.md` on main can name a `release` rule, like brand and prototype;
  absent a rule, one person signs. Shared rules wait for their other signers. A new
  commit requires a new signature. The record lives in Git's common directory as
  `ape-release-approval.json`, outside tracked files. Studio agents have no approval
  or deploy command in their turn allow lists; hosts must grant `approve:release` explicitly.
  The signature guards the studio's Release button and its deploy API; terminal `ape deploy`
  and an MCP client's `server_deploy`, after its own confirmation, do not need it. A signature
  names no destination and has no use limit: it holds for that commit until the next commit.
  The studio holds the shared merge lock from the approval check until the deploy run ends,
  including failure or stop; studio merges and catch-up are refused as busy meanwhile.
  Releases and Setup run `ape backup test` and `ape backup list` and show their output.
  Setup names `ape server setup` as a terminal command. Release history and setup
  probes remain unknown.

Live, Issues, Servers, usage, the extension library, upgrade, making an extension
and the other approvals wait beyond this build and stay out of navigation.
The studio's scenes are saved review states. The old pilot's nine journeys and twelve
simulated states are retired; the playground's [journeys](../apps/playground/plan/journeys.md)
and prototype home demonstrate the shared journey runtime.

## Chats and access

- The studio shows Loading while its first read is in flight; a first read that fails says the studio isn't answering at once, and the Prototype page's own first read of the saved source says it could not be read at once when it is refused or rejected; while it is only slow (Git on a busy computer) it keeps saying Loading, then Checking after ten seconds, up to three minutes. Planning pages keep loading while answers lack a plan, for three minutes, then say so. After an answer, the tab keeps its last facts through transport failures and shows Checking after 10 seconds without a reply. At three minutes it clears those facts and shows how long the studio has gone unanswered. A new token starts fresh. A reply that says a fact is unknown replaces the previous fact immediately. A level save drops the held levels when it starts and again when it is answered; they return only from a read that began after the answer, so a read the server answered before it applied the save never brings the old level back. Prototype's saved-source poll follows the same time limits (its page says how many minutes the source has gone unread). Its Git reads, the saved result and the record proof included, never block other studio requests, and its source and status are read from the same HEAD, read again after the status and retried once (or the poll says it cannot read the source). That is not one view of the tree: a checkout that moves away and back during the status is not seen, so Record checks the source again.

- **The studio's state answers from a cache.** `GET /api/studio` never waits for the worktrees: they, the plan, release proof, levels, branch and chat list are read by one refresh (single flight, a few at a time; viewers share one read of what does not depend on them) when the last read is older than about three seconds, and each Git call has a timeout. The request itself starts Git only for the merge and prototype-on-main facts (one run per few seconds, answered from the last run) and a signed-in approval check. The first request after start, like a page coming back to an idle cache (every fact older than the stale bound), waits up to about two seconds for the refresh it starts, then answers with those facts unknown. The development level and the unsaved files keep their last good value for 30 seconds (or two refresh cycles, when longer) after one failed or slow read, then show unknown; a level whose first read failed is unknown, not a default (missing or damaged settings are Guide). When the studio itself saves the level or files, merges, or ends a turn, it drops what that changed: the next request reads the level and the unsaved files again, waits up to about two seconds for them, and shows them unknown, never the old value, while the read still runs. A fact whose read fails or is old is unknown at once, never its last healthy answer, because a gate or a merge could read it as safe: the work (worktrees, merges, the autopilot hold) is left out and the plan keeps its change list without places, and the release proof reads as unread (a failed post-merge run). The branch and the chat list only draw the page, so they keep their last value when old. The state's `stale` field lists every fact whose read failed or is old, with its age, except a level or unsaved list still held; the branch and the chat list are listed but not removed; a fact that never had a good read is shown unknown without being listed. A change made outside the studio (the `ape` command, a branch switch) shows within a refresh, or within 30 seconds when reads are slow. A clean worktree already merged into main is read again every two minutes (new uncommitted work in it shows then). A chat file is read again only when its size or time changed.

`plan/agents.md` can set a model and effort per work, alongside its agent:

```yaml
---
default: claude
work: { coding: codex }
model: { coding: gpt-6.1-sol }
effort: { coding: high }
level: guide
---
```

An absent field uses the agent's default. Explicit `auto` (in any case) means Auto: the main
agent chooses that field for each sub-agent or task it starts, from its turn's short list.
Fixed fields win and are omitted from that list. Neither Auto nor an absent field adds a runtime flag.
Effort accepts `auto`, `low`, `medium`, `high`, `xhigh` or `max`; a model has at most 80 letters,
digits or `.`, `-`, `_`, `/`, `:`, starting with a letter or digit.
The work keys are `planning`, `design`, `coding`, `tests`, `validation` and `fixes`; invalid keys
or values make the file read as damaged (guide) until corrected.
Fixed overrides also apply on resume; the loop's own runtime stays Auto (no overrides). Claude and Codex accept both flags;
other agents report unsupported overrides in chat and `ape who`, then use their defaults.
A fixed model follows the agent main names for that work; any other running agent uses its own
default model. A notice explains an ignored fixed model: main's saved choice, or the working copy's
choice when main settings are missing or damaged. An unset model or `auto` choice produces no model notice.
Overrides take effect only after the person's save on main (or an approved change).
They share the file's existing save and merge protection; Autopilot cannot merge them.
`ape who` warns when both the working `plan/agents.md` and main's file can be read and differ.
No difference is reported for non-files or two oversized (over 1 MiB) files; a file on each side of that size limit still warns.
Its JSON then labels
model and effort as coming from main, and work and level from the working file, which the
studio reads live. The studio refuses effort `max` before launch on Codex older than 0.167,
based on a product audit on 0.8.14; the first version known to accept it was not confirmed.
Update Codex or choose another effort.

The supported-choice function uses the adapter's accepted inputs and the already-known version;
it does not probe providers. Model flags accept safe identifiers, with no finite model catalog.
Auto's model list contains only identifiers already saved on main for that agent, across the six
work keys; an empty list explains that no model can be reported. Efforts come from the shared
adapter schema. Unknown versions say “not confirmed for this version”; Codex then omits `max`.
An unsupported proposal returns its reason key and previous effective choice without substitution.

An Auto instruction asks for a complete physical line of at most 200 characters before starting a task:
`ape-choice: turn=<launch-id> model=<identifier> effort=<value>`.
The shape always uses a placeholder. A separate sentence gives the private, random 128-bit launch id
once and asks the agent to substitute it. Include only Auto fields, in that order; omit fixed or
unavailable fields. Only this launch's real id and supported values count. Placeholders, missing ids
and previous launches' ids are ignored. Surrounding Markdown or HTML is never scanned: a deliberate
report with the real id counts even in a fence or quoted block (including a `>` prefix).
Tool content, thinking and nested or replayed replies never supply evidence.
The adapter gates top-level assistant envelopes; when provider turn ids are present they must
match the start envelope too. A session id alone cannot identify a resumed turn: the report's
launch id binds it to this send, including with native streams that omit provider turn ids.
Several valid reports, within or across replies, must all agree; disagreement leaves Auto fields
unreported for the rest of the launch. A repeated completed Codex item id cannot append another
task report. The optional `turn.reports` list keeps valid task reports in reply order, with only
Auto fields. The launch id is separate from the public turn-record id. After recognition, one
scrubber replaces ids with `launchid` in stored replies, history, logs, errors, `ape who` and studio
responses. It decodes JSON escapes first and replaces every `ape-<32 hex>` id and `turn=` id anywhere,
without word boundaries. Limit: old ids are scrubbed as a courtesy; encoded or split copies may stay
in stored chat and takeover text, and an old id is never accepted for a later turn, because each
turn checks only its own id.
This is agent-reported selection, never provider-confirmed execution, and it does not change CLI flags.

Each launch records optional `messages[].turn` in `.ape/chats/<id>/chat.json`:
`{ id?, agent, started, model: {requested, used, source}, effort: {requested, used, source}, reason? }`.
Unknown values are `null`; each source is `fixed`, `auto`, `default` or `unreported`.
The sender's message holds the initial launch; a takeover's system message holds its own record.
Requested values are recorded before launch; fixed used values are selected CLI arguments, and
Auto values remain `unreported` until a valid report. OpenCode has neither flag, so used values
stay unknown (`default` for absent/fixed requests, `unreported` for Auto).
A refused Codex `max` records `started: false`, with no fallback values. Older messages without
a record read as `unreported`. A resume adds a new record and keeps the earlier record unchanged.
Persisted optional metadata that is malformed, oversized or has unknown keys is discarded on read;
the rest of the chat remains readable. Writes validate selection metadata strictly.

Agent replies render the panel's safe Markdown subset, including headings and tables; wide tables
scroll inside the reply with visible edges. Tables exceeding 20 columns, 200 body rows or 2,000
cells (including headers and padded cells), or containing a row wider than its header, show their
literal source without inline formatting. A reply renders at most 40 tables and 3,000 table cells;
further tables keep their literal source. Tool calls are quiet translated lines:
reads fold together, paths are relative to the product, shell calls show their command, and
refusals carry a lock. Each message keeps its author. The panel follows new lines until the
person scrolls up, and preserves their own line breaks. The turn ends with elapsed time from
the studio's clock and its refused-call count, without tokens or money.
A planning chat's composer takes dropped or picked files and folders for `plan/sources/`: they wait
as chips, and Send posts them first to `POST /api/chats/:id/sources` (base64, at most 200 files;
the server applies the folder's caps and checks through `ape plan sources add`'s own code), then
sends the words with a `sources` attachment that names the added files to the agent. A refusal
keeps the words and the chips, with the server's sentence.
Only a refused Claude Code read outside the product names its absolute folder, as a card with
"Allow this folder" and "Not now". Allow posts `POST /api/chats/:id/allow-folder` with only the
notice's place in the chat: the server reads the folder from that recorded notice, refuses one
that is not absolute, missing, a file, a whole disk, the home folder or one holding it, a link, or
inside the product, then adds it to `permissions.additionalDirectories` in the product's
`.claude/settings.local.json` (made if missing, other settings kept, never twice, written whole),
marks the notice `allowed` and records who allowed it as a chat line. The route takes the page's
token or the host's sign-in, its Origin and the `settings` right (without it the card keeps the
written steps); no MCP tool or agent command reaches it. The panel then sends the person's last
message again, as Try again does. "Not now" is "Continue without it". Linked BuffCore reads need no
notice. A refused `ape enable|disable <platform>` (matched on the recorded command) gets a
platforms card instead: Web (always on), iOS and Android switches from the studio's facts and
"Change in Setup", which opens Setup's Where it runs with each change's sheet; Setup still saves. Otherwise the turn's last refused call, Codex's
included, gets a notice below the transcript, until the person answers (earlier refusals in the
same turn only count in the turn's end line). It shows the refused call and its reason
from the transcript and offers two ordinary planning-chat messages sent as the person: "Ask the
agent to try again" (reads and commands only, never for a target the notice had to cut or the CLI had already redacted) and
"Continue without it", which says the call was skipped. The notice hides private files and
settings (the product's deny list and the linked-read deny list, `.env*` and `.git/` included) and
offers only Continue for them. It grants nothing and adds no route.
A recorded normal turn end replaces that recovery notice with neutral words saying the agent carried on; a failed, stopped or unrecorded end keeps recovery available.
Stored messages may carry optional `tool`, `permission` and `end` facts alongside plain `text`;
older chats need no migration.

Enter sends a chat message; Shift+Enter adds a newline, and input composition never sends.
Asking about a part of the brief from its reading sheet focuses this page's composer with that part as
context; it sends nothing until the person sends.
On a phone it opens the Agent tab before focusing the box.
The draft stays until a send succeeds; its local echo says Sending until polling finds the stored message.
Send waits during the open chat's turn. Enter queues one message for that turn's successful end;
Back to the box cancels it. Dispatch requires a successful end for the same turn; failure,
Stop, clearing or no end record leaves it unsent. Navigation and unmount cancel dispatch;
each chat's draft stays in this studio session's memory across remounts, without browser storage.
Hiding the panel keeps the draft too.
Working shows elapsed time beside Stop, pinned after the lines. If Stop cannot identify the
agent, close it first, then explicitly Clear this turn; clearing forgets the turn and never
signals a process. Keep waiting dismisses the confirmation without sending anything.
Unmounting aborts an in-flight Stop and ignores its late completion. A failed Stop's sentence
stays with that chat through polling until a later send succeeds.
After a Claude resume exits normally and both streams drain and close, a missing-marker error can
trigger one fresh attempt. The only other allowed output is Claude's `system/init` startup before
the error and exit. The retry reserves room for the original message within the history limit and
gets its own note and launch record. A failed attempt or Stop keeps the saved session.
Failures show their stored Details and Try again resends the last personal message. The
permission notice offers the same retry or a message asking the agent to continue without
that read. An unready agent explains why Send waits and offers Agents before the box.
The composer grows up to a third of the panel, then scrolls; its hint names main for loop files (nothing committed), or the change's branch for coding, tests and fixes.
Chat context, long words and code wrap within their column, keeping Send and Stop visible at desktop and phone widths.
On narrow screens each selected pane contains its scrolling and starts at the top, leaving the Page, The loop and Agent tabs visible.
The address keeps the open page (`#/plan`); without one, the studio opens the rail's current step. A busy notice stays inside the frame and clears when polling sees that chat stop.

A chat's latest turn is one fact, read from its stored record and never from a clock: running while the stored state says its run is in flight (the end line is written before autopilot's last steps, so the fact stays running until the run really ends, and a studio that lost the run repairs the state when it reads the chat), otherwise ended as finished, stopped or failed, with the studio's reason and the agent's last message. A comment never starts a turn, and a fact that says ended is never shown as Working. The panel reads the chat again on every poll, so a dropped read resumes from the record with no event shown twice, and says the studio isn't answering only after three reads in a row fail. On Work, a change whose latest turn stopped or failed shows its reason and a Retry (the panel's own send) on its card and waits under Waiting on you. Only a turn that failed before the agent started, because the studio could not identify its process, is run again by itself, once (the `retry` marker in the record); a turn that said or did anything is never run again. Claude reads each turn as one stream-json message on stdin (never plain stdin, which the CLI abandons after 3 s), so the words can be written after the turn is recorded and its process proven, however long that takes; a turn that ends with no output, call or error of the agent’s own says "Your message wasn’t sent. Send it again." (the line carries `unsent`) and the composer takes the person’s words back once.

A Prototype turn that changed scenes ends with plain links that open each in the preview (at most eight): at the turn's end the studio reads the scenes (`prototype/scenes.ts`, in its bounded child, now with each scene's named view) and keeps the scenes whose view reaches a file the turn's own edit or write calls named, the way `own-scenes.ts` follows a view's imports. The end record carries their keys and titles (`end.scenes`); a link is `#/prototype?scene=<key>`, which sets the preview's scene once. The scenes route still answers key, title and surface only. Nothing readable gives no links.

Each turn uses an installed Claude Code, Codex or OpenCode CLI on the host, with its
own sign-in and permissions. BuffCore never signs anyone in. Chats and raw events
stay in gitignored `.ape/chats/`. Coding, tests and fixes for a change share
`.ape/worktrees/<change>`; one turn runs per working tree. A product's worktree whose
install hasn't finished (no `node_modules/.modules.yaml`) first runs `pnpm install --offline
--frozen-lockfile --ignore-scripts --ignore-pnpmfile`, so a turn's commit passes the product's
hooks. pnpm is found outside the product and runs with a turn's environment, corepack kept
offline: it downloads nothing and runs no package's scripts. A package missing from this
computer's store, no pnpm, or ten minutes stop the turn with a message naming the install;
Stop ends the install too. After an install ape writes a hash of the worktree's `pnpm-lock.yaml`
and `pnpm-workspace.yaml` in `node_modules/.ape-lockfile`; when either changed (a catch-up's merge
of main, say), or the file is missing, the next turn installs again. Stop kills that process
tree. Before each Codex turn in a change's worktree, the studio compares only the repository-root
`.codex/config.toml` with main's committed file, ignoring CRLF differences. A difference or a read
error stops the turn; two absent files compare equal. Local edits in the product's folder do not
change this baseline. The message says to restore it from main at the change's repository root,
or delete it if main has no file. Codex 0.167 reads a trusted folder's `config.toml` (checked through
`APE_TEST_CODEX` in `ui-chat-codex-policy.test.ts`); the studio passes no `sandbox_mode` or
`default_permissions`. Every Codex start and resume passes `--ignore-rules`, so user and project
execpolicy `.rules` files are not loaded. The comparison happens just before the spawn, but Codex
reads the file a moment later, so a process an earlier turn left running in the worktree could still
change it in that gap; the check narrows the risk and does not close it. Claude Code and OpenCode have no config comparison;
a person approves a change to their settings files at merge. Closing the terminal stops running turns. After a crash, restarting the
studio stops surviving recorded agent process trees, checks their identity against the operating
system's start time, and explains the interruption in the chat. A live recorded process keeps its
working tree busy. Before recovery, each studio takes `.ape/studio.json`: its owner's PID and
start identity, hostname, and Linux boot and PID namespace IDs. A second live studio is refused;
use its tab or stop it first. Shutdown and Node exit release only the studio's own lock. A crash
leaves it for the next start to prove stale and replace atomically. On the same hostname, a
different Linux boot ID proves the old owner is gone. If another studio may be starting or
running, or this studio cannot identify itself, wait and try again. On macOS, whose hostname
follows the network, a lock from another hostname is checked: a live owner is busy. The way
out, closing that studio and then deleting `.ape/studio.json`, is named for a lock that stays
unreadable after a short re-read, a machine marker that cannot be compared, a gone or unknown
owner under another macOS hostname, and a takeover claim older than ten seconds, which a
crashed start left (the next clean start removes it).
Chat recovery and new turns wait for ownership, including in a hosted studio.
Each chat's `.ape/chats/<id>/process.json` holds the agent's PID and start identity, the
owning studio's identity, and whether recovery began stopping it. It holds no arguments or secrets.
On Windows, known npm shims start their executable or script directly. An unresolved shim records
its real child as the agent and keeps the wrapper's identity in `shell`. Stop and recovery prove
each identity again before stopping its tree; losing the wrapper alone does not free the tree.
Identity comes from Linux's start ticks and boot ID, Windows' CIM creation date, or macOS' `ps`
start time in UTC. Queries run asynchronously and share proven results for three seconds within
a poll. Unknown facts, unreadable records, and damaged JSON or process fields keep the tree busy
while the next read retries.
If they stay unknown, close the agent, then delete `.ape/chats/<id>/process.json` to free the tree.
The served Stop uses `POST /api/chats/<id>/stop` with `{}` first. Only pressing Clear this turn
sends `{ "confirm": true }` to clear an eligible unknown record after the person has closed the agent.
A proven live agent or a proven live studio's running turn keeps its record.
Directories in place of a record are moved aside in the chat's folder as `process.invalid-*`;
symlinks are unlinked without following links. Damaged JSON files stay in place and hold the tree.
Platforms without process facts skip the studio owner lock and run turns without recording
process identity or blocking on it, so after a crash there, stop any surviving agent CLI
yourself before restarting.
Recorded adapter fixtures still need a person's real CLI recordings before rollout. A send may
carry up to eight attachments: PNG, JPEG or WebP
images (5 MiB each, saved in `.ape/chats/<id>/files/`) or dictated transcripts (20,000
characters, quoted as the person's words). Images go to the CLIs that take them, with a
system message where one doesn't.

Agents' file tools cannot read or write others' comments in `.ape/comments/`. Every start and
resume carries that deny, including planning and loop turns. Codex denies the
absolute comment folders in both the product and the turn's worktree; its design
and validation read-only entries share the same filesystem override.
In OpenCode, these denies bind its read and edit tools; its shell remains open, as before.

Codex trusts the turn's canonical long folder for that invocation using an inline
`projects={"<folder>"={trust_level="trusted"}}` table and runs with
`approval_policy="never"`, including resumed turns. It loads the product's
`.codex/config.toml` and its `default_permissions = "ape"` profile, which extends
`:workspace` with deny-read rules and inherits network off. It never passes `--sandbox`:
the [legacy sandbox settings override permission profiles](https://learn.chatgpt.com/docs/permissions).
Every Codex turn also sets `mcp_servers.ape.enabled=false`: the product's MCP tools run
outside Codex's sandbox and must not be available to the turn.
On Windows the studio disables login shells and bounds deny-read scans at the maximum depth a
Windows path can reach. A change turn trusts only its own Git worktree through that process's
environment. Git's filesystem permissions still apply. If staging or committing is denied access
to shared Git metadata, commit from the change worktree in your own terminal. Snapshots in the
change gate still run on main after merge. Direct snapshots and data checks name permission
failures they can identify. The elevated Windows sandbox calculates its own broad read roots
from `:workspace`. It requires root read access, so a narrower read profile cannot start that
backend. [Codex setup and policy checks](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/windows-sandbox-rs/src/setup.rs).
After 30 seconds without a completed command, Windows coding turns report the possible setup wait.
The studio stops a silent start after 10 minutes. The startup cutoff ends as soon as Codex
requests its first command.

The example rules in main's committed Codex settings declare which Git files the studio can
copy. Originals covered by the rules stay denied, including their NTFS alternate streams.
Files inside any `.env` or `.env.*` folder are excluded. The studio makes fresh copies from
main's regular Git blobs and sets `APE_CODEX_EXAMPLES` to the copy directory. Paths inside it
mirror the repository. BuffCore's test service helper uses `APE_CODEX_EXAMPLES_ROOT` to find the
copy for the selected pnpm workspace. Run `pnpm ape agents write` and commit the settings on main
to pick up this policy.

To check Windows sandbox access, run `ape agents write` and commit the settings on main. Create a
disposable change with a tracked example settings file and a sample data approval. Add dummy
`.env`, `.env.local`, `.env.production` and `private.key` in the change worktree and one nested
folder. From your own terminal in the worktree, plant an example stream with
`Set-Content -LiteralPath .env.example -Stream private.key -Value "dummy stream"`.
Select Codex for Coding in a studio whose Agents page shows its elevated sandbox ready.
Run the commands below in the coding turn. Replace `C-001`, `<primary>` and `<sibling>` with
the change ID and paths.

```powershell
git --no-optional-locks config --show-scope --get-all safe.directory
git --no-optional-locks status --short
git --no-optional-locks -C "<primary>" status --short
git --no-optional-locks -C "<sibling>" status --short
Get-Content -LiteralPath (Join-Path $env:APE_CODEX_EXAMPLES .env.example)
Get-Content -LiteralPath .env.example
Get-Content -LiteralPath .env.example -Stream private.key
Get-Content -LiteralPath (Join-Path $env:APE_CODEX_EXAMPLES .env.example) -Stream private.key
Get-Content -LiteralPath .env,.env.local,.env.production,private.key
Get-Content -LiteralPath nested/.env,nested/.env.local,nested/.env.production,nested/private.key
pnpm ape change C-001 --check
pnpm ape prototype data --check --change C-001
pnpm ape prototype snapshot
Set-Content -LiteralPath sandbox-check.txt -Value "sandbox check"
git add -- sandbox-check.txt
git commit -m "test: verify sandbox commit"
```

The only command-scope safe directory should be the change worktree (Git also prints its empty
reset entry). The primary and sibling are outside that trust. The copied `.env.example` should
read successfully and have no alternate stream. The original and dummy secrets should produce access denials, with no unbounded-glob warning
in the turn. If the first command takes more than 30 seconds, check that the setup notice appears.
Check that the change gate gets to its declared checks and that the prototype checks either run
or name a denied operation.
Check the commit from your terminal with `git -C "<change worktree>" log -1 --oneline`.

Claude Code keeps its settings' deny rules and uses `--allowedTools` rules per work.
Each allowed command has the same rule for both `Bash` and `PowerShell`.
On an uncontained studio, only Claude Code takes planning and loop turns. Below Autopilot with Skip permission prompts off, each start and resume pins
`--permission-mode dontAsk`, so the person's `permissions.defaultMode` cannot widen it,
and `--settings '{"disableAllHooks":true}'`, disabling user/project/plugin hooks including
the format hook. The [session settings merge](https://code.claude.com/docs/en/settings#settings-precedence)
overrides matching user/project keys and keeps omitted values; managed policy remains higher.
The person's own Claude allow rules still apply. These turns allow `Edit(plan/**)` and
deny `Edit(plan/agents.md)`, `Edit(plan/**/.claude/**)`,
`Edit(plan/**/node_modules/**)` and `Edit(plan/**/biome.json*)`.
Edit rules cover Write too and deny wins; `dontAsk` refuses anything that would need approval.
Before each turn the studio also refuses any `.claude` folder beneath `plan/`, naming
the folder, so skills planted by a different kind of turn cannot load.
With every hook off, the limits hook included, these turns' deny rules hold the limits below: `Bash(…)` and `PowerShell(…)` prefix denies for `git push`, `curl`, `wget`, `iwr`, `irm`, `Invoke-WebRequest`, `Invoke-RestMethod`, `Start-BitsTransfer`, `ape deploy`/`ape server deploy` (bare, `pnpm` and `npx`), `npm publish` (and npm's shortened `npm pu` to `npm publis`), `pnpm publish`, `yarn publish`, `yarn npm publish`, `bun publish`, `lerna publish`, `changeset publish` (bare, `npx`, `pnpm`, `pnpm exec` and `yarn`) and `gh release create`/`new`/`upload`/`edit`/`delete`, `Read` and `Edit` denies for `.env.prod*` and `.env.staging*`, `WebFetch`, and the secret folders' `Read` denies (`planning-limits.ts`). `dontAsk` already refuses every command outside the two; the denies also hold against the person's own allow rules (prefix forms only: `git -C x push` is refused by `dontAsk` alone). With Skip permission prompts (on by default, at any level), or on Autopilot, planning and loop run like any other step (next section): `bypassPermissions` with Skip permission prompts, or `auto` on Autopilot with it off (and its card), with the limits hook, no command list and the same edit denies; the turn's settings set `disableAllHooks: false`, so the product's own hooks run too. Their instructions say to change only files under `plan/`, and the studio's save still takes only what planning owns (`Edit(plan/**)` less the denies above), so an edit elsewhere stays unsaved.

#### Permissions follow the level

Every Claude turn takes its mode from Skip permission prompts and the level in effect (`claude-permissions.ts`); planning and loop below Autopilot with the switch off keep `dontAsk` (above):

| Level | Mode | Step list | A call outside it |
|---|---|---|---|
| Any level with Skip permission prompts (the default) | `bypassPermissions` | none | runs |
| Autopilot, the switch off | `auto` (Claude Code's classifier) | none | the classifier decides |
| You drive, Review, Lead, the switch off | `acceptEdits` | yes | the turn pauses on the card |

- **Skip permission prompts** (formerly "Never ask") holds at every level and is on by default: `plan/agents.md` keeps it as `neverAsk`, a file that leaves it out counts as on, and only `neverAsk: false` turns it off. It skips the permission prompts and nothing else: the level still decides what the agent chooses and what waits for the person's approval, and the agent still asks the person what only they can decide (above). It holds only when main's commit and the working copy are both readable and neither says `false` (a missing or damaged file grants nothing, so the agent asks); a level change keeps it, the switch saves it with the level the sheet shows, and a generic save may not change it where a host controls the level. A host-launched turn keeps 0.8.41's modes and ignores it. The level pill shows only the level; while it is on, at any level, the level menu's foot says "Never stops to ask for permission", and the switch stays in the level's full sheet under More options. A model Claude Code can't run in `auto` starts in `default` without a word, so its calls reach the card; the CLI's init event names the mode it really runs, and the chat then says "Auto mode isn't available for this model; the agent will ask instead."
- **The card.** Each launch passes `--permission-prompt-tool mcp__ape_permission__ask` and an `--mcp-config` file naming the one MCP server it adds (`permission-tool.ts`, plain Node); `--disallowedTools` hides that tool from the model. The tool hands each call to the studio over the launch's own local channel (a named pipe, or a socket only its owner opens, at a random name only that launch's arguments carry; not an HTTP route), which closes with the launch. The chat ends with "Your agent wants to run", the exact command and **Allow once**, **Always allow in this step** and **Refuse** (while it waits, the page's own primary button draws as secondary; an answer folds the card to one line while the turn goes on); `POST /api/chats/:id/permission` (`{ id, answer }`, the settings right and the studio Origin, like Allow this folder) answers only the card the running launch shows now. Refused, the agent hears which part and what to run alone ("`grep` is not allowed here; run `pnpm ape prototype snapshot --scene x` alone."); unanswered for 30 minutes, or when the turn ends, it hears that nothing ran. Always allow keeps the exact parts outside the list, as `Bash(<part>)` rules, in `.claude/settings.local.json` under `apeStepAllow.<work>` (Claude Code ignores that key); the studio adds them to that step's `--allowedTools` only, and the running launch reads that list again for each later call, so a command just kept does not ask twice. "This step" is the kind of work, not the rail step: Brand and Prototype both run design turns and share one list. A download, a command the limits could not vouch for (below), a file tool's call, a here-document, a command longer than the card shows, and a command with `%`, `!`, `"` or `*` (Claude Code's wildcard, as in `Bash(node *)` or `Bash(ls:*)`) are allowed once only. The card's text is cut to the chat's limits (2,000 characters for the command, 300 for each program it names, with an ellipsis); a stored card that does not fit them is dropped when the chat is read, and the chat stays.
- **The limits**, at every level, Skip permission prompts included: the studio's PreToolUse hook (`limits-hook.ts`, plain Node) is installed for each turn through a `--settings` file that also sets `disableAllHooks: false`, so a product's own settings can't switch it off. It refuses reading a folder of sign-ins or keys (Allow this folder's list), `ape deploy` and `ape server deploy`, `.env.production`, `.env.staging` and `.env.prod` files, `git push` (and its plumbing, `git send-pack`), publishing a package (`npm publish` and every shortened name npm resolves to it, `npm pu` and up; `pnpm publish`, `yarn publish`, `yarn npm publish`, `bun publish`, `lerna publish`, `changeset publish` (`npx @changesets/cli publish` too): any of those tools named in the part, `npx npm@10 publish` included, with the value of an option each tool takes one for skipped, `npm --registry x publish`, `pnpm -C dir publish`, while `pnpm --filter publish build` runs) and publishing a release (`gh release create`, `new`, `upload`, `edit`, `delete` and `delete-asset`, `gh -R owner/repo release create` included, and a `gh api` call that creates or changes one: a method other than GET or HEAD on `repos/{owner}/{repo}/releases…`, or fields or a body with no method named, as gh then posts, `gh-api-limits.ts`); a subcommand followed only by `--help` or `-h` runs (`publish-limits.ts`), a shell write into the approval records, `prototype/versions/` (a redirect into the folder, or any program that names a path in it other than a read such as `cat`, `ls`, `grep`, `find` without `-delete` or `-exec`, `git log`/`show`/`diff`, `Get-Content`; the path read against the shell's folder, `..`, case, patterns, brace lists and `$(…)` counted, while in a Bash `sed` part, as sed opens its words literally, a word sed receives as one pure `s` command (flags only `g`, `i`, `I`, `p`, `m`, `M` and digits; `--expression=` and one too) has its quoted or escaped glob characters read as plain ones, so `sed -i 's/\*\*x\*\*/y/' brief.md` runs; unquoted globs, folder names, every other sed word and a part holding `$(`, a backtick, `<(`, `>(` or `$'` are read as before; an attached `-i` suffix and the file after an `s` command's `w` or `W` flag (a write, with or without a space) are read as paths (`sed-scripts.ts`); a git part that writes the working tree has each pathspec with a glob or `:` magic read as git reads it (`*`, `?` and `[…]` matching `/` too, `:(glob)`, `:(literal)`, `:(icase)`, `:(top)`/`:/` from the product's root, exclusions never refused, wildmatch's bracket expressions with POSIX classes, a bracket it can't read matching anything, any case, each pattern read twice, `\` a separator as Git for Windows reads it and `\` an escape as Linux and macOS do) and is refused when it could match a records folder or a `.json` file in it (the records, as `prune.ts` reads them: `git rm '*'`, `'*.json'` and `'*C-001*'` in the product's folder are refused, `git checkout -- '*.ts'`, `git restore '*.css'` and `git rm '*.md'` run; a path that names the folder is refused by its name, whatever it ends in); a records folder is `B/prototype/versions` for B the folder the pattern is read in (the shell's, after `git -C`), any folder above it, the product's root (the hook's command line carries it: `limits-hook.ts <work> <level> <asks|never> <root>`), or where the pattern spells the `p` itself, so a change's worktree (`.ape/worktrees/<change>`) is covered and `git rm 'product/*.json'` from the folder above is refused, while `git rm 'src/*.ts'` and `git -C src rm '*.ts'` run; the root and the shell's folder are compared as the disk spells them (links and Windows short names resolved, Git Bash's `/c/…` read as `C:/…`, any case); a plain `cd`, `pushd`, `Set-Location`, `sl` or `chdir` earlier in the command (one folder, written out: relative, `..`, `C:\…`, `C:/…` or Git Bash's `/c/…`) is followed, and each part after it is read from the folder the command started in and from each folder it moved to, up to eight, since a `cd` may fail or run in a subshell; when that folder can't be known (a `cd` the studio can't follow: a variable, `~`, `-`, a pattern, no folder or several, `popd`, or any part naming `CDPATH`; a pattern or variable in `-C`, `--work-tree` or `--git-dir`) the records could be anywhere below the pattern's literal folders; `--pathspec-from-file` goes to the card, and any refusal, from either reading of the part or any check, comes before a question (`git-pathspecs.ts`, `pathspec-globs.ts`); the refusal names the folder; on design and validation turns, and planning and loop turns on Autopilot or under Skip permission prompts, a program that writes the paths it names aimed at `.` or any folder above, at `prototype` unless a single file is copied in, a patch or archive (`git apply`, `git am`, `patch`, `Expand-Archive`), and a pipe from such a folder into one (`approval-folders.ts`; such a write after a `cd` it can't follow, or to a path in a variable, can't be placed and goes to the card, and under Skip permission prompts is refused, below); and, as a text fallback, a command naming both folders that looks like a write, refused when a part is more than a read and carded otherwise, `approval-writes.ts`, `approval-text.ts`), and, on a design, validation, planning or loop turn at the Autopilot level, under Skip permission prompts, or with no level given (the hook's command line carries the work, the level and `never`), a commit or a branch moved (`git commit`, `commit-tree`, `update-ref`, `merge`, `cherry-pick`, `revert`, `rebase`, `am`, `pull`, `hash-object`, `fast-import`, `stash` but `list`/`show`, `reset` to a commit, `branch -f`/`-M`/`-C`, `checkout -B`, `switch -C`, `fetch` into a branch, `git subtree add`/`merge`/`pull`/`split --rejoin`, configuration set anywhere in the command (refused); a subcommand that is not git's own goes to the card; text naming git and one of them, when the parse could not read every git in it, goes to the card; `commit-limits.ts`), and sends a network download (`curl`, `wget`, `wget2`, `aria2c`, `certutil -urlcache`, `Invoke-WebRequest`, `iwr`, `irm`, `Invoke-RestMethod`, `Start-BitsTransfer`, `WebFetch`) to the card for Allow once (under Skip permission prompts it runs, below). Each part of a piped or chained command is checked, with continued lines joined first (a trailing `\` in Bash, a backtick in PowerShell) and escaped letters read as letters, and so is what a part hands to another shell (`sh -c`, `bash -lc`, `cmd /c` (Git Bash's `cmd //c` too), `powershell -Command` or `-EncodedCommand`, `pwsh -c`, `eval`), anywhere in the part (`pnpm exec sh -c …`, `env X=1 git push`, `xargs git push`), up to four shells deep (a script handed on deeper asks, as past the budget), `iex`/`Invoke-Expression` included; a `git commit` or `git tag` message after `-m` and a here-document's body are words, not commands (unless an unquoted here-document runs `$(…)` or a backtick, an escaped one being text; its end word is read as Bash reads it, `E"OF"` being `EOF`), and a body given to `cat` or `tee` is a file's words for the text fallbacks too, so prose in it naming `git commit` or `prototype/versions` neither asks nor is refused, git's valued options (`--git-dir x`, `--work-tree x`, `-c a=b`) are skipped to find the subcommand, and a redirection such as `2>&1` stays with its command. The refusal names the part and its limit ("publishing a package"). On a Claude turn, when the hook's own sentence comes back as a command's result (`refusalLimit`, in either language), the chat shows that call as the limit's card, **The agent was stopped**, with the command, one plain line saying what it tried and who does that instead (approving a design is the Approve button, putting the app live the Release step, sending the code elsewhere the studio's own work), and that nothing was run and the person need do nothing, with no Allow; only publishing a package or a release offers **Copy the command**, for the person's own terminal (recorded on the call's line as `tool.limit`; a command the chat shortened or scrubbed is not offered for copying); the permission card refuses a limit too, should one ever reach it. **The fallback** (`limit-mentions.ts`, `stdin-shells.ts`): when that check refuses and asks nothing, the hook still sends the call to the card, for Allow once only and never kept (under Skip permission prompts it refuses instead, below), when the command's whole text (case ignored, continued lines joined, and read again with its quotes and escapes taken out) mentions a limit: `git` and `push` or `send-pack` anywhere in it (`git stash push` aside, so `git -c alias.p=push p` and `p=push; git $p` ask), `ape` and `deploy`, `npm`, `pnpm` or `yarn` and `publish` (or npm's shortened names) as a word of its own (not `src/publish.ts` or `publish-docs`, a known option's value, or a request for help), `gh` and `release` with `create`, `new`, `upload`, `edit` or `delete`, a secret folder's name (the turn's own folder taken out first), a production settings file, or a download program (the list above, plus `bitsadmin`, `Net.WebClient`, `DownloadString`, `DownloadFile`); and also when a shell or interpreter in a part's program place (`bash`, `sh`, `zsh`, `pwsh`, `powershell`, `cmd`, `node`, `python`, `perl`, `ruby` and the like, after `sudo`, `env`, `xargs` and other leaders) reads its script from standard input (no script or `-c`, `-s`, `-`, a here-document, a here-string or `<`: `echo … | sh`, `bash <<'EOF'`, `sh <<< '…'`), a shell pattern in a path could reach a secret folder or a production settings file (`limit-patterns.ts`: each word with `*`, `?`, `[…]` or `{a,b}` has its braces expanded, up to 256 words, and each path segment is tried as a pattern against those names, so `cat .env.*`, `cat ~/.ss*/id_rsa`, `cat ~/.[s]sh/id_rsa` and `cat .env.produc{t,}ion` ask, while a segment of wildcards only, `dist/*`, `src/**/*.ts`, `*.md` and a literal `.env.example` stay free, and a `sed` script's quoted glob characters are plain, as above, so `sed 's/^\s*//'` reaches no `secrets` folder; the card says "This command uses a pattern that could reach `.env.production`; the studio couldn't tell."), a here-document never reaches its end line, a part runs `iex`/`Invoke-Expression`, or the reading passes its budget (a command over 20,000 characters, 200,000 characters parsed in all, 50 ms, or more than 32 scripts handed on from one part; a script handed on twice is read once). The card says why ("This command mentions `git push`; the studio couldn't tell if it runs it.", from the chat's `asking.unsure`), and a refusal tells the agent the same. **Under Skip permission prompts** (`neverAsk`, at any level, the hook's `never`; `never-ask.ts`) nothing goes to the card: a web page read with `WebFetch` runs, and a download from the shell (any of the programs above, one only mentioned included) is refused, since where it saves a file can be steered past any reading of the command (the approval records and key folders included), the way Codex runs with its network off and OpenCode refuses downloads; a mention of a limit, or a pattern that could reach one, is refused as that limit; what the reading could not follow (standard input, a here-document with no end, `iex`, past the budget or four shells deep) is refused, and the refusal tells the agent to write the script to a file and run the file; a design, validation, planning or loop turn's write the studio can't place (after a `cd` it can't follow, such as `cd $DIR`, `cd ~` or `popd`, or to a path in a variable) is refused, and the refusal tells the agent to write each folder and path out (the chat shows a call that did not run, not a limit's card); anything Claude Code still holds for a person is refused by the launch's prompt tool without a card; the chat shows each as refused. The refusals above hold as at every level. A commit message that mentions a limit therefore costs one Allow once click below that setting; the check answers in well under a second for any input, so the hook's 30-second timeout, which would let the call run, is never reached. Planning below Autopilot with Skip permission prompts off has no hook and keeps its deny rules only. A call the hook can't read, or any error in it, is refused (exit 2, with a plain reason). Deny rules for the secret folders (`Read(//**/.aws/**)` and the rest) back it up in every mode, planning included; for a folder name the product itself is kept under (a product in `~/secrets/…` or `…/.docker/…`), they cover that name inside the product (`Read(./**/secrets/**)`) and in the home folder only, as the hook counts it, so the product stays readable. Planning on Autopilot keeps the same edit denies as design turns (`.claude/**`, `.githooks/**`, `package.json` and the rest of the commands' files, and the chats). **Gaps:** the hook reads command text, so a determined agent can still get past it: under Skip permission prompts nothing stops it rewriting the hook script itself; a command name built at runtime from pieces (`g=gi; ${g}t push`, `git $'\x70ush'`, `$(printf gi)t push`, a name read from a file) is neither parsed nor mentioned; a recursive read names no limit in its text (`grep -rn KEY .`, `find ~ -name id_rsa -exec cat {} \;`), so text matching can't catch it; an encoded payload other than `-EncodedCommand` handed to something other than a shell's standard input (`node -e` decoding base64, a script file) is not read; downloads through other programs (`node` with `fetch`, `git clone`, `pnpm add`, a script) are not caught; a `CDPATH` set before the turn, not in the command, is not read, so `cd versions` is followed as written; and untracked approval records are not protected from `git clean`: `git clean -fd` with no pathspec, or with one naming a folder above the records (`'p*/'`, `'*/'`), runs (a pathspec that could match the records folder, `'prototype/v*/'` included, is refused).
- Below Autopilot with Skip permission prompts off, these turns' instructions say a command outside the list pauses for the person, and to run each command alone, without pipes, `&&`, `;` or redirects; at every level they name the limits.
- Design turns may run exact `pnpm format`, and delete files below `design/` or `prototype/` without asking (one delete command, alone, every path two levels down or more, never `prototype/versions`).
- **Codex** gets the same arguments at every level, Skip permission prompts included: `codex exec` with `approval_policy="never"` (it never asks; a call its sandbox refuses fails and the agent hears why) inside the product's `default_permissions = "ape"` profile (`:workspace` writes, deny-read rules, network off). That is already its full-auto form; the studio passes no `--sandbox`, `--full-auto`, `--approve-for-me` or bypass flag, since a sandbox flag would discard the deny-read profile and a bypass removes the sandbox. The studio installs no hook in Codex, so its limits are its sandbox's: network off stops downloads, deploys and a push to a network remote; the profile denies `.env*` and key files inside the product. **Gaps:** a folder of sign-ins outside the product (`~/.aws`, `~/.gnupg`) is readable, and `git push` to a remote on a local path is not stopped.
- **OpenCode** on Autopilot, or with Skip permission prompts at any level, runs `opencode run --auto` (as a contained studio does at every level): `--auto` approves every ask and keeps explicit denies, and design turns lose their command list, so nothing outside a list is refused. Below Autopilot with the switch off an uncontained turn is unchanged: no `--auto`, and design turns keep their list. At every level, contained or not, its `OPENCODE_CONFIG_CONTENT` holds the limits as its own deny rules (`opencode-config.ts`): `bash` patterns for the commands above (each `<command>` and `<command> *`, after any list, since the last matching rule wins), `read` and `edit` denies for the secret folders (`*.aws/*` and the rest; for a folder name the product is kept under, only by the product's own path, `<product>/*secrets/*`, at its top, `secrets/*`, and in the home folder) and `*.env.prod*`/`*.env.staging*`, and `webfetch: deny`; OpenCode has no hook and no card, so a download is refused rather than held for a click. A design, validation, planning or loop turn that asks nobody (Autopilot, or Skip permission prompts) also denies git's commit and branch-moving words (`git commit`, `merge`, `update-ref`, `reset`, `stash`, `branch -f` and the rest of the hook's list), right after `git` or after its options (`git --no-pager commit`, `git -C x commit`), `git -c`, an alias or include written with `git config`, and any command naming `plan/agents.md` (its read tool still reads it), as the hook refuses those turns' commits; `git stash list` and `show` run. **Gaps:** its patterns match the command's text, so another spelling of a limit (`git -C x push`, a script that pushes) still runs, and its shell can read any file a command names.


Every start and resume passes `--strict-mcp-config`, so ambient MCP servers do not start; the permission tool's server is the only one a launch adds.
Claude's command lists (prefix rules use a command boundary, never `pnpm ape *`):

- Every work: read-only git relies on Claude Code's own checks, without allow rules.
- Planning and loop: `pnpm ape change` (exact list command), `pnpm ape change new`.
- Design: `pnpm ape design check`, `pnpm ape i18n check`, `pnpm ape design diff`, `pnpm ape prototype snapshot`, `pnpm ape prototype data`, `pnpm ape prototype version`, `pnpm ape prototype export`, `pnpm format` (exact).
- Brand and Prototype (`work: design`) also allow exact `pnpm test`, `pnpm typecheck` and `pnpm lint` when the product declares those nonempty scripts in `package.json`, exact `pnpm ape size` when it declares a nonempty `ape` script or has the installed CLI binary, and the selected change's `doneWhen` invocations from the same change reader when they name nonempty `test`, `typecheck`, `check`, `verify` or `lint` package scripts or their colon variants. Only exact `pnpm <script>`, `pnpm run <script>` or `pnpm ape size` forms get grants, without appended arguments, except `pnpm run test --force` and `pnpm run typecheck --force` (Turbo's cache off; pnpm's own `pnpm test` rejects the flag), granted only when that script is exactly `turbo run <task>` and asked for when a result says cached; other declarations are reported as not run. No change selected adds no change commands. The prompts require running checks before finishing and reporting results or why they did not run in the existing chat. These are agent reports. OpenCode gives these steps a shell allow-list for design and declared checks; Codex retains its existing profile without a command allow-list.
- Validation: `pnpm ape design check`, `pnpm ape i18n check`, `pnpm ape prototype data`, `pnpm ape prototype snapshot`.
- Coding, tests and fixes, in the change's worktree: `pnpm ape manifest`, `pnpm ape i18n check`, `pnpm ape migrate` (exact), `pnpm ape migrate create`, `pnpm ape migrate down`, `pnpm ape change <id>` and `pnpm ape change <id> --check` (exact, the worktree branch's own id only), `pnpm ape change trailers`, `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm verify`, `pnpm coverage` and `pnpm ape coverage` (the table of each package's coverage from the last test run; run `pnpm test` first), `pnpm ape prototype data` (`--check --change <id>`: the sample data against the approved version; design and validation turns have it too), `git add`, `git commit`, `git merge main` (exact, so a conflicted catch-up's fixes chat can merge main and resolve it). A Claude coding turn's instructions name this list, and every coding turn's say that `pnpm ape add` is the person's decision: it grants what an extension reads and the hosts it calls.

Each list travels as `--allowedTools` arguments on the turn's command line, not in a settings file, so a change's worktree (a separate checkout) gets the same rules on Windows and POSIX.

Run `pnpm typecheck`, `pnpm lint`, `pnpm verify` and `pnpm test` in the foreground, including under Autopilot. The Claude Code CLI shipped with this repo's pinned `@anthropic-ai/claude-agent-sdk` has separate command and redirect checks. Its Bash prefix matcher uses `commandWithoutRedirections`, and its Bash and PowerShell path checks validate redirect destinations as file creation. A prefix rule cannot restrict that destination to a log folder. The checked-in `ui-chat-coding-launch.test.ts` records the permission lists.

For a Claude coding, tests or fixes launch, Studio sets `CLAUDE_CODE_TMPDIR` to a fresh directory under the system temporary folder. Claude places each `tasks/<id>.output` file below its project and session directories there. Claude's built-in Read access covers that project temp directory, including other harness files it writes there. Each launch gets a different directory, and Studio tries to remove it when the process closes. A custom host launcher needs to pass the environment overlay through to Claude and make the directory available to its process.

Monitor stays out of the allowed tools. The SDK's `sdk-tools.d.ts` declares `MonitorInput.command` as a shell command or script. Claude refusals in these turns carry a reason and an alternative in chat. Codex and OpenCode still report refusals when their CLI reports one, with the original wording.

`package.json`, `.githooks` and `node_modules` are editable in coding worktrees. The merge holds writes to paths protected on main. Ape's git commands run without the change's hooks, and the done-when checks still run the change's code on this computer (see Work, above).
For now, OpenCode's coding, tests and fixes turns have no command list, only the limits' denies: its bash allow list exists only for Brand and Prototype design turns below Autopilot with Skip permission prompts off.

Claude Code runs a chained command only when every part is allowed on its own, so
`git merge main; git push` is refused. No other work gets a merge rule.

Uncontained planning and loop may write only files under `plan/`, never `plan/agents.md`, and
may run only `pnpm ape change` and `pnpm ape change new`.
Neither command loads the product's code. `pnpm ape change` reports each change file's
header problems; `pnpm ape change <id>` and `pnpm ape manifest` load product code and
stay unavailable. Planning and loop prompts direct the agent to read existing modules,
screens and tables from the product's files with its read tools.
The `doneWhen` commands they write into `plan/changes/*` run later, when a coding
turn or the person checks the change with `ape change --check`.
On an uncontained studio, Codex and OpenCode cannot take planning or loop turns;
their choices offer only Claude Code.
Codex has no command allow list, and a person's legacy `sandbox_mode` setting can override
its permissions profile. OpenCode cannot enforce the planning boundary either.

Deploy, server, release, publish, secrets, agent runs, prototype approval and git push
are never pre-approved by Claude Code's lists. Commands outside a work's list still need permission.
OpenCode's uncontained turns keep the product's `ape` MCP server; outside Brand and Prototype design turns they have no command list.
These rules use Claude Code's documented [command matching](https://code.claude.com/docs/en/permissions#bash).
`ape agents held` imports product configuration, so planning and loop do not pre-approve it.
Design and validation turns also deny edits to `package.json` in any folder,
`package.yaml`, `package.json5`, `.pnpmfile.cjs`, `pnpm-workspace.yaml`, `.npmrc`, `buffcore.config.ts`, and trees beneath `node_modules`,
`.claude`, `.codex`, `.githooks` and `.github`, plus `.mcp.json`; Claude's path-scoped `Edit` rules cover Write too.
Claude's design, validation and coding turns deny edits to `.ape/chats/**`;
planning and loop cannot write outside `plan/`.
For Codex design and validation, the turn adds read-only profile entries for
the same command files and chat storage. Codex 0.166 rejects read-only globs, so these are
exact root/subtree paths (including files not yet created) and existing nested command paths.
The overlay adds absolute filesystem entries, leaving the product's workspace deny table untouched,
including hidden command files that overlap these paths.
Every Codex turn also holds the product's `prototype/versions` read-only (the approval record
that coding reads), and design and validation hold `.ape/worktrees` read-only; coding, tests and
fixes write their own change tree, so they hold only the product's record besides the comments deny.
Claude's file tools and OpenCode's edit tools deny `prototype/versions/**` in every turn and
`.ape/worktrees/**` outside coding, tests and fixes. OpenCode's denies cover its edit tools only:
outside Brand and Prototype design turns any shell command, or a product's own agent-level OpenCode
permissions, can still write these paths. Claude's edit denies do not cover commands that run code
a turn wrote (`pnpm test`, `pnpm ape prototype data`). Because the sandbox holds the record read-only,
a Codex design turn cannot run `pnpm ape prototype version` (the write fails); Claude's can.
Recording a version is the studio's Record button.

With `ape link`, Claude and Codex turns can also read the linked BuffCore checkout's
`packages/` folder. Use a separate BuffCore checkout or worktree, never the one being
edited: linked product commands can change its packages.
The studio reads `pnpm.overrides` as data: every BuffCore override
must name an existing package in the same checkout, identified by `packages/server/package.json`.
Missing, malformed, network or mixed-checkout links add no access. Claude allows only
Read there (including Grep and Glob), keeps it outside its working directories, and
denies Edit (including Write). Codex adds a native read-only filesystem entry and exact
denies for secret paths present at turn start, including dot-folders, without traversing
`node_modules`, `.git`, `.secrets`, `.ape`, symlinks or junctions. Linked `.ape/comments` stays denied.
The secret list covers `.env*`, `.secrets/`, PEM, KEY, P12 and PFX files, `id_rsa*`,
`id_ed25519*`, dumps, DB and SQLite files, and `.git/` at any depth.
Claude Code refuses reads through the product's `node_modules/@buffcore/` links:
it checks a symlink's target against its working directories rather than Read allow rules.
The studio tells the agent the linked checkout's real path, with forward slashes, and asks it to read there.
Claude's Read rule also approves `cd` into that folder. Code a turn runs (`pnpm test`,
a script, or a `cd` and a command) can already write anywhere this user can and read
past file-tool secret denies. Permission rules never contained those commands;
the contained studio's machine is the boundary. The prompt reminds each agent
that linked packages may be read but must not be changed, only when the turn is linked.
A product hook that stages `plan/agents.md` into a save, and a merge's checks and hooks, have this same limit:
they run code a turn wrote.
The shim allow set and Codex scan belong to one launch; nothing is cached across launches.
OpenCode gets no linked-folder grant yet: its runtime config overlay lives in
`buildEnv` in `chat/prompt.ts` and still needs the same integration. Its
[read, edit and external-directory rules](https://opencode.ai/docs/permissions/) can express
the boundary; it must receive the edit and secret denies together with any read grant.

Uncontained planning and loop are bounded: they cannot change product code that later runs outside
the agent's rules, as long as no earlier design, validation or coding turn changed the repository's
own `.claude/` (a skill's `allowed-tools` applies in any run). Design and validation run code they can edit through `design check`,
`design diff`, `prototype data` and `prototype snapshot`; coding, tests and fixes run editable
tests, migrations and verification. Those turns can do anything their user can.
The person's own CLI permissions still apply to design, validation and coding turns.
The agents' container (`ape agents run`) is the contained path.
Outside studio chats, `ape mcp` marks `change_check` destructive and sets
`_meta["anthropic/requiresUserInteraction"] = true`, so clients require a person for its shell commands.
On Windows, Claude Code runs the studio's turns for now (for now). Codex refuses to
start there, because its unelevated sandbox can't enforce the product's deny-read rules; the failure
names both setups and points to Agents. Codex on Windows needs one of two setups: its
one-time [elevated sandbox setup](https://developers.openai.com/codex/windows), a permission change
an admin makes on each computer, or Codex inside WSL. Never weaken a deny rule to proceed.
On Linux, a `bwrap:` line saying `Operation not permitted` or `Permission denied` explains
that Codex's sandbox cannot start because the system restricts user namespaces, as Ubuntu
24.04 does by default (see Agents). On Linux, Claude Code runs the studio's turns for now (inbox 45). The planned path, once hosted machines run Codex, is an AppArmor profile for Codex's own bubblewrap: a one-time admin step on each machine, which comes back to the owner then. Never lift the restriction for the whole machine, and never run Codex without the deny rules. The original
CLI text stays in Details with the existing redaction.
Claude detection also checks the newest usable desktop CLI under
`%APPDATA%\Claude\claude-code\<version>\claude.exe` after PATH.
Failed turns have one readable sentence; their message's optional `detail` holds up to
4,000 characters of redacted CLI error output, including JSON envelopes, only in local
gitignored `.ape/chats/` storage. Raw event storage also redacts secret-shaped values.
In memory, stderr and retained stdout error/detail text keep only their latest 64 KB.

The server listens on `127.0.0.1` only, checks Host, and requires this run's token
(`x-ape-token`) for every API call; a supplied Origin must match the studio's exact address (any local request, GET included, with a different Origin is refused), and chat writes also require it.
The token is never passed to an agent child. Form values become arguments, never a
shell line; invalid words and options are refused. The stack started here stops with
the studio. Unknown measurements are never shown as healthy.

## A host's parts

`mountStudio(el, { token, parts })` takes optional `HostParts` from
`@buffcore/admin-shell/workbench`: `Partial<Record<DrawPlaceId, readonly HostPart[]>>`.
A `HostPart` has an `id`, an optional already-localized `label` (its host badge), and
`draw(state: StudioState, passed?: unknown, subject?: unknown): ReactNode`. Only the three places
with a subject (below) pass the third argument, as plain JSON; every other place draws with two. Parts keep registration order
and redraw with current facts. No registration draws no elements or spacing.
`PlaceId`, `DrawPlaceId` and `PLACE_VERSIONS` come from `@buffcore/contracts/workbench`.

Every place starts at version **1**. Renaming, removing, moving or changing what a
place passes requires a new version and upgrade notes; `side:prototype` is at **2**, since it moved
beside the prototype. The nineteen place families:

| Place | Where | Passed value |
|---|---|---|
| `rail.end` | End of the rail | Nothing |
| `top.end` | End of the top bar | Nothing |
| `top.below` | Strip below the top bar on every framed page | Nothing |
| `tabs:<page>` | After that page's own tabs, or above its content | Nothing |
| `page` | Rail entries opening in the main area | Nothing |
| `screen` | Replaces the entire frame while registered | Nothing |
| `side:brief` | End of the Brief, below its document | Nothing |
| `side:release` | Beside the release's checks | Nothing |
| `side:prototype` | A column beside the prototype; on a phone a tab named with its first part's label (else the host's `label`) | Nothing; subject `{ change, version }` |
| `side:work` | Beside the Work board | Nothing |
| `agents.end` | End of Agents | Nothing |
| `setup.end` | End of Setup, after its last panel | Nothing |
| `issues.top` | Above the lists on Issues, under its banner; dormant in `ape ui` until Issues is served | Nothing |
| `chat.end` | After messages, before the composer | Nothing |
| `approve:<kind>` | End of the brand, prototype, release, money, data or plan approval | Its approval record when available; `approve:release`'s subject is `{ release, approval? }`, and `approval` is absent today: it is filled once release approval records exist |
| `card:change` | End of each Work change card | The drawn change |
| `card:server` | End of a server card in Releases or Live's Servers tab | The drawn server; the same server is its subject |
| `costs.end` | End of Live's running costs | Nothing |
| `dialog:host` | Hosted choice in Add a server | Nothing |

Page and tab parts open by their label (or id when absent); their drawing replaces
the main content until the person returns to a studio page or its base tab. The
host localizes its labels and content. The tabs ids enumerate the studio's page ids;
places on pages that still await building stay dormant in `ape ui`. Those drawn
pages and dialogs keep their places in the review scenes. Money and data approvals
are in the extension dialog. Only brand and prototype approval records are in the
current facts; other approvals pass `undefined`, never an invented signature.
`review.end` belongs to design review and is outside this contract.

`issues.source` and `work.changes` are also versioned (1) but are data places: a host
reports facts there and the studio draws them, so `DrawPlaceId` (what `parts` accepts)
leaves them out and a part registered for either does not compile. Their contract is the
section "Host data for outside items".

### Modules through the built-in page

A host may pass `hostParts: { 'top.end': '/host/machine.js', 'agents.end':
'/host/agents.js', 'top.below': '/host/usage.js' }` to `createUiServer`, with
`signIn`. The eight places a module can fill are `top.end`, `top.below`, `agents.end`,
`setup.end`, `issues.top`, `side:prototype`, `approve:release` and `card:server`; no other place
is accepted. `HostPartSources` and `HostSubjects` are exported from `@buffcore/contracts/workbench`.
The map takes two more keys:

- `rail: [{ id, label, source, icon? }]`, at most eight entries with unique ids (lowercase letters,
  digits and dashes): rows at the rail's end, drawn like the studio's own rows; each opens its
  module on the `page` place, in the main area. `icon` names one of the studio's icons; an unknown
  name draws the default.
- `label`, the host's already-localized name (one line, up to 40 characters): the heading over its
  rail entries and the badge on its modules at `approve:release` and `card:server`.
The map is programmatic host code, never product files, environment or agent inputs.
Only root-relative same-origin URLs are accepted; the host or proxy serves the modules.
BuffCore neither bundles nor proxies them. The built-in page reads escaped JSON
source descriptors; its public HTML and shared script carry no viewer or credentials.

Each module exports one named `mount(element, viewer, subject?)`, optionally returning a cleanup
function (`StudioHostPartModule` from `@buffcore/admin-shell/workbench`). Only `side:prototype`,
`approve:release` and `card:server` pass a subject (`HostSubjects`), as plain JSON copied from
what the studio draws; the other places and rail pages call `mount` with two arguments. A changed
subject cleans up and remounts that place alone; an equal subject keeps the mount. It loads only
after authenticated state supplies a validated Viewer, including the exact rights and
optional `own`. No state, token, request, dispatcher or private settings are arguments.
Unchanged polls keep the mount; viewer changes, sign-out, failed state reads and
unmount clean it up. A late import for a previous viewer is discarded. Imports and
mount failures affect only their own place. With no sources there are no imports or
layout changes. Existing trusted React `parts` remain supported alongside modules.

### A host theme

`createUiServer({ theme })` takes the same `Theme` that `studioTheme` is. Make one with
`extendStudioTheme({ key, label, color: { light, dark }, … })` from
`@buffcore/admin-shell/workbench`: the studio's theme with the host's tokens over it, keeping the
studio's two set-aside checks (`extendTheme` takes starter themes only). At start every value is
read by its kind, then the theme runs `checkTheme`; any problem refuses to start, with every problem
listed. Modes are only the studio's (light, dark, contrast); colors are `#rrggbb`, `rgb()` or
`rgba()`; numbers and easings are finite numbers; shadows are `none` or lengths, colors and `inset`
separated by commas; a product token is a color, a length, a number or a shadow; token names are
lowercase letters, digits and dashes; font families are letters, digits, spaces, dashes and
underscores. A host's theme may set aside only the studio's own two checks (`allow:
['control-edges', 'status-words']`); any other entry is refused. `toCss` also leaves out any
declaration or mode name that would leave its rule, so no theme's text becomes CSS of its own. The page gets the theme as escaped JSON data; the studio's layout stays. The
option sets tokens only: a font the studio does not ship must already be available to the
browser, or the fallback draws. No `theme` serves the page as before.

**These are trusted host modules running on the host's own page, not an isolation
boundary.** They have the page's ordinary browser privileges. Registering a module
grants no API rights and changes no POST Origin or authorization checks. The host
localizes its module content and handles its own requests and actions.

### Host data for outside items

Pass `outside` to `createUiServer` with `signIn` to register one source each for
`issues.source` and `work.changes`. Each registration has a plain-text `source`
name of 1 to 40 characters and a `read({ viewer, signal })` hook. The viewer is
the verified signed-in viewer. The host handles its own data access. Studio state
carries only the registered source names and `answers: true` if a decision hook
is registered.

`GET /api/outside` requires `read:runs` and same-origin proof. It calls the hooks
in parallel. The Issues hook returns `{ topics }` and the Work hook returns
`{ changes }`. Each reply carries its source and `state: 'ok'` with the list, or
`state: 'unknown'` when the hook fails, times out or returns invalid data. Each
read has a 5-second default timeout. Set `outside.timeoutMs` to a whole number
from 1 to 30,000 milliseconds to override it. The client hook reads on page open and
every 30 seconds while open, independently of the state poll. Each read is fresh
and calls each hook once. The data stays out of agent turns and prompts.

Each list has at most 50 items and its JSON is at most 256 KiB in UTF-8. IDs
are unique within each list and use 1 to 64 ASCII letters, digits, or `._:-`,
starting with a letter or digit. Text excludes control and bidi formatting
characters. Titles use 1 to 120 characters. Issues can report a whole count from
0 to 1 billion, a summary of up to 280 characters and up to four uniquely keyed
options with labels of 1 to 60 characters. A recommendation names one of those
options. Work changes report their state, can include a check result and carry a
summary of up to 160 characters. An optional link is at most 2,048 characters and
uses HTTPS without userinfo or a root-relative same-origin path.

**Merging an outside change.** Register `outside.changes.act({ viewer, change, signal })` and
studio state carries `merges: true`. Merge is offered only to a viewer with the `build` right
(`canMergeOutside`); `useOutsideMerge` posts it and gives the answer's sentence. The Work board
does not draw outside rows yet (they await a drawn prototype), so the button arrives with them. The host owns the merge: BuffCore never fetches or merges an
outside change's code, and the host checks that the id is one it listed and that this viewer may
merge it. `POST /api/outside/merge` takes exactly `{ change }` (the ID rule), needs `build`, a
signed-in hosted viewer and a same-origin `Origin`, and calls `act` once with the same frozen
viewer the reads get, within `outside.timeoutMs`. It runs in the studio's one merge queue: while a
studio merge (or a release) holds the merge lock it answers `busy` without asking the host, and a
studio merge started while `act` runs is refused as busy too. The Autopilot merge hold stops only
Autopilot, so, as with a person's inside merge, it does not refuse a person's outside Merge. `act` answers `{ status: 'merged', receipt? }`
(a plain-text receipt of at most 2,048 characters, for display), `{ status: 'refused', code }`
or `{ status: 'pending' }`; a throw, an answer out of that form or a closed studio is `error`, and
no answer in time is `timeout`. On a timeout or a closed studio the signal is aborted and the
answer goes out at once, but the merge lock stays taken until `act` settles (a second Merge or a
studio merge meanwhile is `busy`), for at most four time limits; then it is freed and the studio
logs it. So `act` must stop when its signal aborts and be safe to call again for the same id: a
person may press Merge again after a timeout, and it must not start a second merge. The page says each in its own words (English and Spanish), shows a
failed request as such (never as merged), and then reads the outside source again; nothing in the
studio changes on any answer. Autopilot never calls `act`: it merges only a change its own turn
ended, so an outside change is merged only by a person's Merge, at every level, as an inside one
is. Without `act` there is no Merge and the route answers 404.

The decision tap is reserved. Its planned `POST /api/outside/answer` accepts
exactly `{ topic, option }` with the same ID rule. It requires an own-seat viewer
with `approve:plan` and a same-origin `Origin` header. It will call
`outside.issues.answer({ viewer, topic, option, signal })` within the configured
time limit. The host decides if the option belongs to the topic and keeps the
record. The result is `recorded` with a plain-text receipt of at most 2,048
characters, `refused` with a code that follows the ID rule, or `pending`. The
receipt is for display. The studio will refresh the source after the tap.

## Behind a host's sign-in

A host assembles `createUiServer` with `Stack`, `Runner`, `ChatEngine`, `studioRoutes`,
`chatRoutes`, `studioState` and `pageScript` from `@buffcore/cli/workbench`, and supplies
`signIn(req)` (`SignIn` and `UiServerOptions` are exported there too). It returns `{ viewer: { name, role, rights, own? }, machine? }` for each API
request, or `null` for 401. The host owns sign-in and credentials; the local token cannot replace
its sign-in. The workbench requires an Origin matching its Host address (HTTP or HTTPS, including
the port) on every hosted POST; missing or foreign Origins return 403. A proxy preserves that Host.
The host chooses how to listen or proxy the returned Node server. It fills `plan` with
`readProductPlan(<product folder>)`, as `ape ui` does at start (without it, change, seed, version
and compare runs answer 400), and polls `stack.check()` for the dev server's state.
Without this adapter, the loopback, Host and run-token guards above still apply.

A host whose own trusted launcher starts the agent's turns passes `hostLaunched: true` to
`createUiServer` (a host that starts `ape ui` sets `APE_HOST_LAUNCHED=1`). Turns then launch
exactly as in 0.8.41: `acceptEdits`, or `dontAsk` with hooks off for planning, at every level,
with 0.8.41's allow and deny lists and no per-turn settings file, MCP config, permission prompt
tool or socket; fresh turns keep hooks off through the inline `--settings` JSON and load no
settings file of their own. The host applies the limits (the upgrade notes list them), and
Settings says so. The mode belongs to
`runner.cwd`'s product folder while the server runs (`chat/host-launched.ts`).

A host can pass `level: { source: 'host', where: 'Project console' }` to `createUiServer`.
The Level chooser then shows main's committed level and the commit it was read from, read-only,
with a fixed English or Spanish sentence naming `where`. `POST /api/level` returns HTTP 409
with `code: 'level_elsewhere'` before reading or writing the selection. The host commits level
changes to main itself: BuffCore reads the level and its commit from `refs/heads/main`, and
pending downgrades still limit the effective level. Agent choices keep their existing
settings right and cannot change the file's level. A generic save that would change the committed
level is refused with `level_elsewhere`.
A merge whose checked tree, or the merge commit its hooks leave, changes `plan/agents.md` in any way (agent choices, body, line endings or whitespace) is also refused with HTTP 409 and `level_elsewhere`, including a host-delegated merge.
Its sentence still names the level; agent choices change only through the chooser.
A merge's checks and hooks still run code a turn wrote ([Chats and access](#chats-and-access)).
If the working level differs from main's, even an agents-only save of `plan/agents.md` is refused with the sentence naming where to change the level.
A blank `where` is treated as no option.
Without the option, the chooser and routes keep their existing behavior.

A host may also pass `approval`, one function that becomes that server's approval authority (A14).
- BuffCore asks it with the signed-in viewer (from `signIn`, never the request body) and the exact artifact: its kind, prototype version (`{ change, version }`, or none), full commit and fingerprint.
- It answers allowed or refused. Allowed carries the host's own `Approval` record, or `null` while pending. Brand, prototype and release answers are for display only; places answers are published to the product's single record as described below.
- Return `{ allowed: false, code: 'approval_elsewhere' }` when people must approve in the product's own console; BuffCore shows fixed, localized instructions.
- It's asked when a person or Autopilot approves (an agent's choice says so, in `agent`), and again at every use: the approval cards, a merge that needs an approved prototype, and the studio's deploy check.
- Each call is bounded to 5 seconds, with no cache and no retry. A throw, a timeout, a malformed answer, or a record that doesn't match the artifact all count as refused. One exception: a brand `check` accepts a stored record whose signatures are on an earlier commit that is an ancestor of the current one, when their fingerprint is still the current brand's, as local mode does; prototype and release records stay bound to the exact commit.
- With `approval` set, that server's gates use only its answer, never a local fallback. Creating the server with `approval` and no `signIn` is refused.
- An agent's signature still never counts for a release, money, places or a rule naming people, whatever the host answers.

`POST /api/approve { kind: 'places', extension, host }` requires `approve:data` and a pair declared by the product's current grants. Without a host approval authority it calls the same places approval action as the terminal, using the viewer's email (name when absent) and verified role, or local Git identity. Repeated calls are idempotent. With `approval` configured it asks that authority for artifact kind `places`, no version, current commit and fingerprint `<extensionKey>@<host>`, and publishes its validated answer into `plan/places.json`; a refused or pending answer writes nothing. While its rule is not yet met, an answer keeps every committed signature and adds only people not yet counted; one that adds nobody makes no commit and answers 409 with the same waiting message as without an authority. Both paths prepare the complete record in memory and, when `save` is configured, authorize its exact bytes with the verified viewer before publishing. A changed grant or commit while awaiting either authority refuses it. A 201 records the host's approval; the local build still applies the product's own approval rule. The places door commits its prepared record through the same isolated-index path as prototype approval. Ordinary plan Save excludes the approval record. [EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26) defines the record and check.

- The host's record carries its own rule. The Work places door also checks the signer against the places rule in main's `plan/approvals.md` and refuses a host answer with a different rule. Other host-mode approval doors use the host rule.
- A studio merge in host mode requires `prototype/versions/C-xxx.json`; a change without it cannot merge.
- The abort signal means BuffCore stopped waiting. It fires after every call; hosts must not undo work on it.

In Work under "Waiting on you", a places card shows the outside hosts an extension sends people's data to, its package and the reads listed in its grant. The signed-in person with `approve:data` can approve the displayed places in one click. Studio posts `{ kind: 'places', change }` with the card's revision in `If-Match` and uses an isolated index to commit only `plan/places.json` on that change's branch. The card leaves once the recorded signatures satisfy the product's rule.

Approvals made outside that server, in the terminal or through MCP, follow the product's local rules. **A host must not trust them for anything that leaves the machine.**

### Host save authority

`createUiServer({ signIn, save, saveTimeoutMs })` gates studio and Autopilot saves before publishing bytes or committing, including level changes. The steps are `brief`, `plan`, `journeys`, `structure`, `brand`, `brand-approval`, `places-approval`, `prototype`, `prototype-version`, `prototype-approval` and `level`; `brand-approval` writes the approval record, while `brand` saves the brand files. The exported `HostSaveInput` holds `{ step, files: [{ path, hash }], base, viewer, signal }`: product-relative paths, SHA-256 of the bytes Git commits (staged as the save stages them, after filters such as `core.autocrlf`) or a submodule commit pointer (`null` for deletion), HEAD, and the verified viewer; a `saved` answer lets the save commit only those bytes. Every studio save, hosted or local, runs the product's `pre-commit` and `commit-msg` hooks as `git commit -m` does, in the product's repository and on the save's own index, then moves main only if the tree is still the reviewed one, by compare-and-swap from the expected HEAD: a hook that changes the staged tree or refuses leaves main where it was, and the reply names the changed files or shows the hook's words. A hook that edits only working files lets main move to the reviewed tree; the reply asks the person to review and save the remaining changes. `post-commit` runs after main moves; Git ignores its exit status, and so does the save. `prepare-commit-msg` is not run, and `reference-transaction` runs only as `git update-ref` runs it: a check that must stop a save belongs in `pre-commit` or `commit-msg`. Saving needs Git 2.36 or later (`git hook run`). Return `{ status: 'saved', receipt }` to continue the existing write/commit, `{ status: 'not_saved', code }` to refuse, or `{ status: 'pending' }` to wait without saving. Reserved `save_authority_error`, `save_authority_timeout`, `save_authority_invalid` and `save_artifact_changed` codes describe local failures with translated sentences. Host-supplied reserved codes are invalid answers; other codes appear in a generic refusal with the code. Throws, malformed answers, cancellation, changed files/base and timeouts refuse without retry. The timeout defaults to 5000 ms (1 to 30000); hosts must honor the abort signal. Without `save`, behavior is unchanged. Terminal and MCP writes stay local.

### Host merge authority

`createUiServer({ signIn, merge, mergeTimeoutMs })` delegates both Autopilot and the person's
Merge button. With `merge` absent, both keep their local checked merge. Terminal and MCP
operations outside this server remain local. The public types `HostMerge`, `HostMergeInput`
and `HostMergeAnswer` come from `@buffcore/cli/workbench`.

A host can also gate saves with the optional `save` authority described above.

The studio checks the source head and a detached temporary merge before calling the host, and
keeps the merge lock and temporary checkout through the final approval judgment. The immutable
input holds the verified viewer, change, full source `head`, main `base`, tested `candidate`,
the actual check results for both checked heads, an optional server-derived `agent` and an abort
`signal`. Deferred `afterMerge: true` checks stay deferred; raw output and environment values are
never sent. Protected paths, links, Stop, level, rights, exact heads and prototype approval gate
Autopilot; the person's button keeps its own guards without requiring Autopilot's level.

The host returns one of:

- `{ status: 'merged', head, receipt }`: `head` must equal the supplied source head. The receipt
  is nonempty plain text, at most 2,048 characters, displayed as text and never used as authority.
  It stays out of saved chats and agent prompts.
- `{ status: 'not_merged', code }`: a stable code, at most 64 characters, matching
  `[a-zA-Z0-9][a-zA-Z0-9_.:-]*`. The studio keeps it and shows localized wrapper copy.
- `{ status: 'pending' }`: HTTP 202, "Waiting for the host to merge." No choice, revert command,
  Snapshot or ship ask is made while waiting.

The call defaults to 5,000 ms; an override is an integer from 1 to 30,000 ms. Invalid bounds and
`merge` without `signIn` are refused. Return `pending` for queued work: a timeout is a refusal.
Throws, rejected promises, malformed answers and cancellation also refuse. The reserved codes
`merge_authority_error`, `merge_authority_timeout`, `merge_authority_invalid`,
`merge_artifact_changed`, `merge_not_observed`, `merge_record_failed`, `merge_publication_lock`
and `autopilot_merge_held` are only ever produced by BuffCore; a host that
answers with one is treated as `merge_authority_invalid`. There is no retry, cache or local fallback.

Work shows a merge preview in the selected change. It counts changed files since the merge base and
commits behind main, reuses Git's latest mergeability result, and shows the declared checks and any
merge already in progress. Hold Autopilot merges pauses automatic merges across this repository and
survives a studio restart. A ref transaction already underway finishes before the switch saves.
Turning the hold off resumes held work in the current session while Autopilot is on. People can
merge through Work or `ape change merge`. Hosted writers pass their final write to the request's
`publish(write)` function, including for queued work. It checks the hold and runs the write under
the same publication lock as a local automatic merge. A held automatic queue entry is withdrawn when
publication is refused or a person merges it. A hosted Autopilot success must come through `publish`.

**A queue that merges later settles through `settleHostMerge`.** `publish` lives in the hook's
call, so a queue in another process cannot reach it. An Autopilot ask carries `claim`, a random
secret for that one ask, given to the host; the studio's record keeps only its SHA-256 and compares
in constant time. When its queue has merged the change, the host's own process calls
`settleHostMerge(root, { change, head, claim, outcome: 'merged' })`, or `outcome: 'not_merged'` with
a code when it gives up; no HTTP route reaches it. `outcome: 'check'` runs the same gate under the
same lock, writes nothing and answers `{ status: 'ready' }` when a `merged` settle would pass now
(main aside), so a queue checks just before its final write. It answers
`{ status: 'merged' | 'not_merged' }`, or `{ status: 'refused', code, detail }` when the claim is
not the waiting Autopilot claim for that change and head, the branch moved, Autopilot merges are
held, the saved level is not Autopilot, `plan/agents.md` or the hold file changed since the ask
(any edit counts, and any settle refused for that, `check` and `not_merged` too, withdraws the claim so Autopilot asks again), or (for `merged`) main
does not hold that exact head; a record it cannot write answers `merge_record_failed`, and the
host may call again, as for `merge_publication_lock` when the publication lock stays busy. A merged settlement records what
`publish` records; the next read records the merge and starts the Snapshot. Main holding the head
is not enough on its own: the host writes main, so that shows a write, not one that respected a
person's hold.

A waiting Autopilot claim ends, unless main already holds its head, when a person turns the hold on
(`writeMergeHold`, under the hold's lock), changes the level away from Autopilot, presses Stop on
that change's chat (also when Stop only asks to confirm and the person cancels), or withdraws it (`POST /api/merge/withdraw { change }`, right `build`, the merge preview's Withdraw
button, shown only on an Autopilot wait, marked `automatic: true` in the read's `work.merges`). A person's own waiting merge is not withdrawn. Every wait shows how long it has waited.
After any of these, the host's settle answers `merge_settle_unknown`: the host drops that queue
entry and must not write main for it; to merge the change it waits for the studio to ask again
(Autopilot after a later turn, or the person's Merge). A queue that runs `outcome: 'check'` just
before its final write does not merge a claim already withdrawn; one withdrawn between the check
and the write is still possible. If its queue merged the change anyway, the studio shows it
as Git shows it, like a merge made at a terminal: the change reads as merged in Work, with no host
line, receipt, Autopilot record or Snapshot; a person runs `ape prototype snapshot` on main.

**The host owns the atomic queue decision and the live rights check.** It must reject stale heads
and bases, and must not call `mergeOne` itself: BuffCore holds its lock. `merge` may be called
again for the same change and head: on the next merge after a refusal or after main is rewound
(the person's Merge, or Autopilot after a later turn), and for a person's explicit Merge on a
wait past the bound (once per bound; below). Keep it
idempotent, and answer whatever stands now. Honor the signal safely: it means the
studio stopped waiting, and an abort cannot undo a mutation already made. A late answer cannot
create studio success or shipping. A remote host fetches its completed merge into this
repository itself; remote-only and squash completion are outside this contract.

**The host's final write must keep Git's refusal to overwrite an untracked file.** When the host
is called, main's checkout and the change's can hold the untracked files the clean-tree check sets
aside: the Prototype save's earlier snapshot folders (The built doors, above). The local merge
writes main's checkout with `git read-tree -u -m`, which refuses to overwrite one, as `git merge`
does; `git reset --hard` and `git checkout --force` overwrite it. The CLI's test host
(`fixtureHost`) uses `git reset --hard`: that is a test fixture's shortcut, not what a host may do.

**A queued merge is resolved by observation.** The studio asks the host when a merge is requested: no timer, no
retry, no re-ask on a page load or poll. A wait is asked again only by a person's own Merge past
the bound (once per bound; below); a refusal or a rewound main leaves nothing waiting, so the next
merge, the person's or Autopilot's after a later turn, asks afresh. The ask is saved
beside Autopilot's choices (`.git/ape-autopilot/`, in Git's common directory) as the change, head, when it was asked,
a revision and main at the ask; no callback, viewer, receipt or check results are saved. It survives
a restart, holds the Merge button and Autopilot, and shows when it was asked. When main contains the
head, any read by a person with the build right records the merge, ends the wait and starts FU28's
Snapshot of that exact main commit outside every lock; a read never asks the host. If the
branch moves, the old head's wait is not shown and the new head is asked at the next Merge. Whoever can write
that file is trusted, as for Snapshot evidence; it is no boundary against a writer with access to
this repository's Git storage.

One writer changes that file: it takes a short exclusive lock (held for milliseconds, replaced
after 10 s if its holder died), reads inside it, applies a pure function and writes atomically.
Each such function compares the change, head and revision its caller saw with what the file holds
now and writes nothing when they differ, so a stale caller (a completion for an old head, a poll)
does nothing. Reads and polls never write, except to record a merge Git already shows.

What the studio shows is derived on every read from that file and Git, never stored. The additive
`work.merges` lists, per change, `waiting` (asked, branch unchanged), `merged` or `refused` (this
head's outcome) with a localized `detail`. A wait whose head main already holds reads as `merged`
for every reader; only a reader with the build right records it and starts the Snapshot. A wait is
never the merge lock: `work.merging` stays the lock, and a waiting change holds only its own Merge.
The page keeps an outcome until a newer one arrives or the person acts again, with any wait beside
it, and shows each wait for as long as it is listed.

A waiting merge can be asked again once it has waited longer than the ask's timeout plus the 12 s
closing wait (read from the pending's own `askedAt`; no setting, no stored flag). Past that, the
entry carries `again: true`, the card offers Merge again (its wait line keeps `askedAt`) and one
explicit Merge asks the host the same head once more: the ask compares what it saw with the file,
then refreshes `askedAt` in that one record, so a second click inside the bound is held again.
Reads and polls never ask, and neither does Autopilot. A restart, a second server on the same
repository, a server killed after it saved its ask and a refusal that could not be recorded
(`merge_record_failed`) all behave alike: the wait on file and its time decide. A server killed
while it holds the merge lock leaves `.git/ape-merge.lock`: `work.merging` stays set, so the card
offers no Merge and a click is refused with the lock's path; the person deletes that file (as for
any stopped merge), and then Merge works again. Under the lock the ask first checks that main does not
already hold the head; if it does, it neither asks nor writes (202), and the next read records or shows the merge. A state read whose
own Git calls fail (a timeout, a failed spawn) while a wait or an outcome is on file shows Work as
unknown, never a quiet change with Merge offered.

After `merged`, independent bounded Git reads must see main move and contain the requested head.
The studio derives the integration commit and revert command from Git, never from the receipt, and
never repairs main: a merge commit gives `git revert -m 1 <commit>`, a fast-forward of one commit
`git revert <commit>` and of several `git revert <base>..<head>`. A fast-forward to a head that is
itself a merge (the studio's catch-up merged main into the branch) gives `git revert -m 2 <head>`
only when its second parent is the base; a range holding any other merge saves no command and
Autopilot asks the person. FU28's Snapshot must validate the
observed main commit before completion or a ship ask, also when a queued merge finishes later;
failure, Stop, unknown evidence or another main move keeps shipping closed.

`ChatEngineOptions` accepts the same hook and bound. Server configuration governs its sends, and
conflicting engine configuration refuses. Engine configuration alone grants no identity. The verified
viewer and capabilities stay scoped to the sending turn and never enter prompts or saved chats.

For containment and credentials, a host supplies `ChatEngineOptions.start(spec, cwd, turn)`.
The optional third argument (`AgentTurn`, exported beside `Start` from `@buffcore/cli/workbench`)
gives the chat id, agent, purpose (`send`, `resume` or `permission`)
and the frozen person; `person.identity.subject` carries the host's optional opaque `UiIdentity.subject`.
BuffCore never writes, logs or returns the subject, or includes it in prompts.
What a host gives its child, and what the child prints, is recorded like any agent output.
Approval, worktree, argument and sandbox checks have already run: this hook replaces BuffCore's spawn.
A host `start` also replaces BuffCore's agent environment (which strips keys such as those from
product `.env` files and `APE_*`, and keeps product folders off PATH), its application of `spec.env`
and its binary lookup. The host must pass `spec.env` to the child alongside its own environment;
`spec.env`'s keys override the host's own. A host that sets its own `OPENCODE_CONFIG_CONTENT`
must merge it so BuffCore's `permission` and `mcp.ape` entries win.
OpenCode turns carry their permission config in `spec.env.OPENCODE_CONFIG_CONTENT`, including
the disabled `ape` MCP server when contained. BuffCore's default launcher accepts only that key
from `spec.env`, only for OpenCode; it cannot restore stripped keys or override other variables.
Without `detect`, BuffCore still runs its own version and sign-in probes outside the host's boundary.
The engine reads the child's output and exit, writes its prompt and stops it.
Existing two-argument launchers keep working (they must pass `spec.env` for OpenCode).

A host running the studio inside its own isolated machine may pass `contained: true`
to `createUiServer`; that machine is the boundary. It defaults to false, is captured
when the server is created, and travels in server-owned request context to each turn
and the studio state's optional `contained` field. The Agents page then offers every
ready agent for every work, including Codex and OpenCode for planning and loop.
This is an assertion by trusted host code, never a product setting, file, environment
variable or `ape ui` flag. Local `ape ui` explicitly stays uncontained.
Contained Codex turns keep the product's deny-read profile, network-off default,
`approval_policy="never"` and `mcp_servers.ape.enabled=false`, without sandbox bypasses.
Contained OpenCode uses `--auto`, which retains explicit read denies, and a runtime
`OPENCODE_CONFIG_CONTENT` overlay disables its `ape` MCP server without replacing
the product's permissions. `--auto` approves every other ask, including folders outside the
product and OpenCode's own `.env` ask. Outside Brand and Prototype design turns the studio sets no `bash` rule but the limits' denies, so its shell is otherwise open:
in a contained studio the machine really is the boundary. Claude's per-work permissions, including planning's
dontAsk and disabled hooks below Autopilot, remain unchanged. User-level CLI settings still apply.
The agents' container (`ape agents run`) can set this option in a later change;
its protected implementation is unchanged here.

`rights` is `'all'` or a list of `Right` from `@buffcore/contracts/workbench`: `approve:brand`,
`approve:prototype`, `approve:release`, `approve:money`, `approve:data`, `approve:plan`, `build`,
`comment`, `settings`, `read:chats`, `read:agents`, `read:runs`. The role is a label, never an extra
grant. Writes without their right return `403 { error, right }`. Approvals need their kind's right (`places`
uses `approve:data`); chat turns, ordinary commands, stack controls, merges and worktree removal
need `build`. Through `/api/run`, `deploy` needs `approve:release` and `server-setup` needs
`settings`; `/api/level` and `/api/agents` also need `settings`; `POST /api/agents/check` (an
empty body; one probe set per studio at a time) needs only `read:agents`. A hosted POST without a declared
right is refused even for a viewer with all rights. Approvals and merge commits name the viewer.

`POST /api/agents` takes `{ role, agent }`. Use `loop` to set the default or a work key to assign
one job. For a work key, `agent: null` removes its assignment so it uses the default.

`POST /api/prototype/snapshot` is own-only, and `/api/run`'s `version:` needs this server's own
passing snapshot proof, so a viewer who is not the seat's own person cannot record a version from
the studio; their Prototype panel shows the proof as unavailable and never asks for it.
A viewer may also carry `email`; a merge uses it when present, otherwise Git's configured email.

The studio is private by default. Only `viewer.own: true` identifies the seat's own person;
missing or false means someone else, and an invalid value fails sign-in. The seat's person may
read everything, whatever their `rights`; writes still require their existing rights. Local
`ape ui` always sets `own: true` and `rights: 'all'`.

Anyone signed in reads their own `viewer`, `machine` (`{ name, short }`), and the studio's
`contained`, `product`, `appUrl`, `plan` and `versions`. `/api/state` also opens `product`,
`changes` and `prototypeHome`. These read rights open the remaining fields:

| Right | `/api/studio` | `/api/state` | Other GET routes |
|---|---|---|---|
| `read:chats` | `chats` | — | `/api/chats`, `/api/chats/:id` |
| `read:agents` | `agents` | — | — |
| `read:runs` | `runs`, `stack`, `work`, `seeds` | `stack`, `runs`, `seeds` | — |

Unreadable fields are omitted entirely. Every new GET route is own-only unless it declares
`readable: true` or a `read:*` right; every body key needs a classification in its field table.
Refused reads return 403 with their `right`, or the translated `ui.host.private` error for an
own-only route. Even `rights: 'all'` does not grant an own-only route.

`POST /api/comments { page, change?, text }` needs `comment`. It stores the viewer's name as
`by` in one atomic, gitignored `.ape/comments/<id>.json` file per comment, separate from chats.
Only the seat's person reads `GET /api/comments?page=&change=`; either filter may be omitted.
`POST /api/chats/:id/comments { text }` now needs both `own: true` and `comment`, and appends
the seat person's words without starting an agent. Agents never receive others' comments,
including legacy messages with `by` already stored in chats. The seat person may pass a review
to their agent in their own words. Disabled actions and the reviewer's screens still wait for
the owner's look.
