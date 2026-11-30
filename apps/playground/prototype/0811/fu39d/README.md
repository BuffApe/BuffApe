# FU39d ? Work prerequisites, drawn

Isolated UX-063 drawing: props-only `WorkView` over a synthetic store, named
states and two replayable journeys. No requests, coding adapters, approval
writers, real prototype navigation or production screen changes.

Eight states cover no selection, missing prototype, unapproved current version,
ready, unknown facts, an older approved version, and both composer selections.
Each has desktop and phone scenes. A blocked selected change opens its own
sample Prototype step. The composer identifies its change; only matching current
approval, change and version with a nonempty draft can queue a sample request.
Changing selection clears the draft/result and rejects stale requests.

English and Spanish catalogs use `t()`, pseudo-locales are enabled, and version
and journey numbers use `Intl`. Existing components and semantic tokens supply
the look. Drawing controls stay outside the proposed Work screen; loading an
approved sample is explicitly synthetic and writes no approval.

Run the local regression tests from the repository root:

```powershell
$env:FU39_BROWSER_URL='http://127.0.0.1:14891'
pnpm exec vitest run --config apps/playground/prototype/0811/fu39d/vitest.config.ts
```

The browser tests use Playwright headless Chromium. They inspect all eight states
at 390/1440, light/dark and en/es/en-XA/ar-XB, measuring controls, scrolling text
contrast, containment and overlap. Keyboard/touch tests replay both journeys and
verify blocked composers and exact change selection. Images stay ignored.

Shared registrations authorized for this night run, for host review:
`apps/playground/prototype/scenes.ts` and
`apps/playground/admin/src/prototype/views.ts`.

Independent risky review, owner look, critique and host final verification
remain pending. The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md)
says, "Do not run it on your own artifact in the same turn you built it."
This drawing creates no version/approval record outside its allowlist. Later
wiring must reconcile FU28/FU29 and preserve the server's real approval guard.

Proposed release note after approval and wiring: Work explains the selected
change's prototype prerequisites and keeps coding bound to its approved version.

Verification: 22 targeted/browser tests passed; eight temporary negative controls
each failed the intended English and Spanish regression. All source was restored.
The fresh browser sweep passed 128 pages and eight final images were reviewed
across all saved states, both widths and modes. An initial sweep was stopped to
correct a separator encoding error; its results were discarded.

Playground: 73 tests passed at its configured coverage floors; admin: 37 passed.
The two Redis-prefix tests were excluded because Redis is stopped. The first
playground coverage run hit a V8 inspector JSON error while finishing
`founder-assistant.test.ts`; that file passed its one solo rerun (two tests), then
the complete suite passed with one worker and valid coverage. Both typechecks,
admin build, design lint and repository lint passed (three existing warnings).

Targeted snapshot: 16 scenes / 32 images. Full snapshot: 566 scenes / 1,132
images. Both passed with zero problems; report, data and design JSON accompany
the drawing. Screenshots remain local and ignored.
