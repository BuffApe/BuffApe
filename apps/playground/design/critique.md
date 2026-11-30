# Critique · Notes · 2026-10-26

Reviewed the Notes prototype on 26 October 2026 — the real screens, the states and the journeys in the
home's panel, the 1440 and 390 captures in light and dark, the Notes scene snapshots and the code — in
two passes: the first found the P0s and P1s below, the fix pass verified them. Verdict: a calm,
well-spoken loop that keeps the list, the long note, the save and the language promises; the live
sign-in remains a prototype fixture, which the build's auth replaces.

## Scores

| Dimension | Score | Band |
|---|---|---|
| Direction and voice | 8 | Strong |
| Hierarchy and clarity | 7 | Strong |
| Detail and craft | 7 | Strong |
| Journeys and functionality | 7 | Strong |
| Innovation and character | 6 | Functional |

## Direction and voice · 8/10

One direction and one voice: calm, plain, specific. `notes-save-failed` and `notes-offline` name the
failure and keep the words; `notes-saved` answers “Saved. AI suggested the title ‘Groceries for
Monday’.”; the helper “Ask AI for a title, or save without one.” is true; the first-note's privacy
line and the AI-off “so this is a plain title” belong. The fix pass took the two chances this
paragraph first named: the English saved strings now use the Spanish's typographic quotes, and the
first note says “Welcome, Ana”, the full name staying in the account.

## Hierarchy and clarity · 7/10

The home shows the app at 1440 and 390 in both modes; the panel puts the seven journeys first and
groups the fifteen states ("New here", "Notes", "The list", "Saving", "The title", "The door",
"Settings"). The list is the returning member's: no tip when notes exist, `Your notes` at 373px on a
phone, two and a half cards at 390, the long note at 130% (`notes-long-scaled`). The loading state
says “Loading notes”. The failed list no longer says “No notes yet”; it says what failed and offers
Try again. The look switchers are at the top of the panel, where a reviewer finds them.

## Detail and craft · 7/10

The Notes bar meets the page at 1440 (the title at x≈511 against the card text at x≈508); Settings,
Sign in and the first-note use the same narrow bar over their narrow pages. NoteCard's title is a
heading; the AI-off title sits above a disabled button; Try again is in the save/offline banner; one
Ana persona and endonyms in every language switcher; the look survives a reload in the URL. The long
note's friend is Rosa, so the member Ana is not asked to leave herself a key.

## Journeys and functionality · 7/10

All seven replay: J6 now carries one kept note, J3 starts on the long note and its 130% scene proves
it, the failed list keeps Try again and hides the empty line, save and offline keep the words and
offer Try again, AI off is a disabled button, and J7 survives a refresh via the URL. The live sign-in
still treats any password as correct: the seeded `wrong-password` state and J6's step show the
failure and the way forward, so the screen is reviewable, but a take-over cannot reproduce the
failure. It is a prototype fixture, not auth.

## Innovation and character · 6/10

The one thing is the title arriving by itself: type, the sparkle button resolves, the save bar names
“Groceries for Monday”; the AI-off plain title is honest. The long note, the list and the retry are
competent BuffCore; the fixes are craft, not character.

## Keep

- The save confirmation and the plain-title fallback (`notes-saved`, `notes-suggestion-off`).
- The failure copy and Try again in the save/offline banner; the words stay.
- The first-note's privacy line and `Later` as a real choice (`first-note`).
- The calm token discipline: one accent, semantic banners, hairline cards, dark a peer
  (`notes.neutral.dark`).
- The review panel's journeys-first order, the grouped states and the phone door.

## Fix

- **P1 — fixed in the fix pass:** the shell screens' bars at 1440. Settings, Sign in and the
  first-note now pass `width="narrow"` to `TopBar`, over their `Page width="narrow"`, as the Notes
  screen passes `width="reading"` over its reading page.
- **Accepted fixture (not P0/P1):** the live sign-in signs in any password. The `wrong-password`
  state and J6's step show the error and the way forward; the build's auth replaces it. Do not read
  the prototype form as auth.
- **No P0 remains.**

## Quick wins (all taken in the fix pass)

- The first note says “Welcome, Ana”; the full name stays in the account.
- The long note's friend is Rosa, so the member Ana is not the person she leaves the key with.
- The English saved strings use the same typographic quotes as the Spanish.
- The tip shows only when the list is genuinely empty, never under a loading or failed list.
- The long note at 1440 and the NoteCard showcase are in the final snapshot's set.

# Critique · the workbench studio · 2026-11-01

Reviewed the studio's 44 scenes (`studio-*`, 01 to 44: the loop's 19 and the building, running and
extensions' 25) at 1440 in light and dark, the English and Spanish catalogs, the real app and the
extension's app screen drawn inside them, the code, and the snapshot (all 593 scenes, 1,186
screenshots, 0 problems in every mode, theme and language; `prototype/snapshots/6c93605e`). Verdict: one calm, honest workbench: the frame, the rail's seals and the
person's approvals read the same on every page; the drawing is views only, so every journey shows one state
of itself and nothing answers a click.

## Scores

| Dimension | Score | Band |
|---|---|---|
| Direction and voice | 8 | Strong |
| Hierarchy and clarity | 7 | Strong |
| Detail and craft | 7 | Strong |
| Journeys and functionality | 6 | Functional |
| Innovation and character | 7 | Strong |

## Direction and voice · 8/10

One look, the playground's own tokens: hairline panels, one accent, the seal in the same place on every
page. “Always you” marks release, money, people's data and a revision; `studio-release`, `studio-revision`,
`studio-extadd`. The words are plain and say who decides: “Waits on you: a clash”, “Your own server”,
“No host is set up on this computer, so every place is empty”. The host card names only what a host adds.

## Hierarchy and clarity · 7/10

Pages answer “what waits for me” first: `studio-work` opens on three lines of Waiting on you before the
board; `studio-release` puts the approval beside what was measured. `studio-agent-states` stacked four
tall alerts above the agents' own setup, and the setup fell below the fold (two columns now). The board
at 1440 keeps all five stages in view only because its columns are narrow (9 rem): a card's long
name wraps to three lines, so a lane with one card is mostly empty space (`studio-hotfix`).

## Detail and craft · 7/10

The snapshot finds nothing: contrast, cut-off text, `en-XA`. The misses a person finds: setup facts
printed raw dates (`2027-01-12` in `studio-setup`; fixed, every date goes through `Intl`); the extension's
phone screen overflowed its panel by 15 px (`studio-extpage`; fixed, its column is wide enough); the host
dialog's two cards are tall at 900 px, so “Use my own server” sits mid-dialog.

## Journeys and functionality · 6/10

Each of the 44 moments is a state of the loop, and together they cover it from a fresh product to making an
extension. But every page is one state: Allow once, Pass to the agent, Approve plan v5, Catch up and
Merge do nothing, and the result (the allowed command, the passed word, the approved plan) is only in
the agent's words. The two cases the design drew and this does not: the after-state of a choice, and a
failure (Docker coming back, a merge that conflicts) on the page itself. This is the build's.

## Innovation and character · 7/10

Three moves that belong to this product: each customer's words carry their own “Pass to the agent” and
the agent's read says it used only those (`studio-issues`); Live's charts mark each release on the day it
went out; the extension's own app screen runs inside its page, on sample data, so a person sees what they
would add (`studio-extpage`, `studio-xbuild`). Nothing else is novel; the board is a board.

## Keep

- The seal and the “Always you” legend, the same everywhere a decision is the person's.
- Customers' words, one “Pass to the agent” each, with the count (`2 of 4 passed to the agent`).
- The real app inside a page, never a drawn copy; the app's screen first so it starts in view.
- The plain reasons on the board: the reason chip and Details › Why on a waiting card.
- The release marks on Live's charts and the issue's day-by-day bars.

## Fix

- **P1, fixed:** the agents' states pushed the agent setup below the fold (`studio-agent-states`): two
  columns now, and the page is the loop's Agents page with the states above it.
- **P1, fixed:** raw ISO dates in Setup and the issue's “First in” (`studio-setup`, `studio-issues`).
- **P1, fixed:** the extension's phone screen wider than its panel (`studio-extpage`, `studio-xbuild`).
- **P1, left for the build:** every action does nothing and each page shows one state; the build wires
  them and draws the after-states.
- **No P0.**

## Quick wins

- The seal on a new place may wrap (taken).
- The Work header's “Milestones” and “Agents” would read better as one pressed pair (a toggle group
  component BuffCore lacks).
- Name the board's columns once, above all lanes, and drop the stage word on each card.
- Give the host dialog's two cards side by side at 1440.
