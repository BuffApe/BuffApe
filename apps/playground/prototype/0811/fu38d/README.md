# FU38d · console preview availability, drawn

An isolated drawing for UX-064. `View.tsx` takes props and callbacks; `App.tsx`
runs it on a synthetic store. No preview URLs, routing contracts, real viewer,
requests, agent calls or production screens change. The ready frame and viewer
use the same local sample console scene, never a borrowed playground console.

Four console states explain ready, no scene, loading and unreachable. Only the
known, ready scene offers the sample viewer. Missing source has neither a frame
nor a viewer action. Loading and failure never appear ready. Retry returns to
loading; the drawing controls provide success or failure. App screen selection
survives switching to any console state and back.

Six saved states (the four console states, app selection and sample viewer) each
have phone and desktop scenes. Two journeys replay failure/retry/recovery/viewer
and return to the selected app screen. The controls outside the view select a
state or step a journey; taking over leaves replay. English and Spanish use local
`t()` catalogs, including pseudo-locales; the sample count and journey positions
use `Intl`. Components and semantic tokens come from the existing design system.

With this worktree's admin Vite server running:

```powershell
$env:FU38_BROWSER_URL='http://127.0.0.1:14881'
pnpm exec vitest run --config apps/playground/prototype/0811/fu38d/vitest.config.ts
```

Checks: 10 render/store regressions and six headless Chromium tests. Four
temporary negative controls each failed both language regressions: absent reason,
missing ready frame, failure presented as ready, and app selection reset.
Source was restored after each. Chromium checks every saved state at 390/1440,
light/dark and four locales (96 pages), plus keyboard/touch and both journeys.
Every button is measured for 44 px targets, containment and overlap; rendered text
is checked for contrast while scrolling. Snapshot images stay ignored under
`prototype/snapshots/fa77ae9e/0811-fu38d-*`.

Final verification passed: 16 targeted/browser tests; 73 playground and 37 admin
tests at their configured coverage floors. `src/redis-prefix.test.ts` (two tests)
was excluded because Redis is stopped. Both typechecks, admin build, design lint
and repository lint passed (three existing lint warnings and the existing build
chunk-size warning). No load failure needed a solo rerun. Targeted snapshot:
12 scenes / 24 images; full snapshot: 562 scenes / 1,124 images, both with zero
problems. Actual images covering all six states, both widths and light/dark were
reviewed. The initial snapshot invocation lacked shell fixture variables; values
from the tracked example resolved validation. An early full run was deliberately
stopped before splitting the review controls; the final run supersedes it.

Shared registrations, authorized by the night-run exception, for host review:
`apps/playground/prototype/scenes.ts` and
`apps/playground/admin/src/prototype/views.ts`.

Founder look, independent check, critique and host final verification remain
pending. The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md)
says, "Do not run it on your own artifact in the same turn you built it."
The host can arrange that review after the owner sees this drawing. Approval
and version records outside this slice's allowlist are not created.

Proposed release note after approval and wiring: The studio explains missing,
loading and unreachable console previews, offers the known console viewer when
ready, and preserves the app's selected screen when switching surfaces.
