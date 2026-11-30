# FU34d · whole change and journey, drawn

The approved drawing for UX-039 and UX-018. Its card bodies now render the real saved-plan component; synthetic fixtures and scene controls stay unchanged.
The two read-only cards extend D2's saved steps/checks with a change's goal, scope, screens and
data, and a journey's base, main steps, alternate/failing paths and final outcome. The synthetic
example is “Cancel too late → call the shop”. No phone call, request or product action runs.

Four seeds show closed cards, complete saved details, partial saved details and long prose/paths.
Absent and empty sections are omitted with a notice naming them. Partial data never borrows
content from the complete seed. The in-memory store opens either card independently; the
reading journey replays opening both. State controls remain outside the cards.

Eight `0811-fu34d-*` scenes show 390 and 1440 widths. All copy, including sample prose, uses
local English/Spanish catalogs and both pseudo-locales. File paths are literal data. Numbers
and missing-section lists use Intl. Existing panels/buttons and semantic tokens supply the look.

From the repository root:

```powershell
$env:FU34_BROWSER_URL='http://127.0.0.1:14823'
pnpm exec vitest run --config apps/playground/prototype/0811/fu34d/vitest.config.ts
```

Twelve rendering/store tests cover every section, omissions, long content and replay.
Six Playwright headless Chromium tests check all four states, modes, widths and locales;
every control measures at least 44 by 44 px, cards do not overlap, sections remain reachable,
and keyboard/touch opening and replay work in English and Spanish. Browser tests also save
ignored full-page phone review images beside the snapshot, including the journey below the fold.
Without the new card bodies, eight detail assertions fail; the original source was restored.

Shared registrations for host review: `prototype/scenes.ts` and
`admin/src/prototype/views.ts`, authorized by the night-run exception.
The owner approved the drawing on 2026-11-12; after-wiring screenshots and host final verification remain pending. The critique skill prohibits same-turn review of one's own drawing.
No change/version record is invented outside this slice's allowlist; the host records approval.

Proposed release note after approval and wiring: Saved change details include goal, scope,
screens, data and checks; journeys show their base, alternate and failure paths, and end state.
