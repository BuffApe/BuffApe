# FU37d · manual prototype snapshot, drawn

An isolated drawing for UX-072. The view takes props and callbacks. Its store,
states and replayable journeys are synthetic: no runner, filesystem, environment,
permission, real recording or approval is accessed. No production screen changes.

The path is Save this step → take snapshot → record version → the review and
approval. One start creates one sample run. Servers-needed, running, stopped,
failed-scene and passed states say what happened and what comes next. Failure
names synthetic scenes and offers retry. Stop and failure cannot unlock Record
version. Proof must match both the displayed saved commit and checkout; edits
invalidate it and late results from an earlier run are ignored. Recording the
sample version leaves approval waiting. No approval control is offered.

Ten saved states each have phone and desktop scenes. Three journeys replay saving
and recording, prerequisites/failure/retry, and stopping/retrying. The controls
outside the view can select any state, supply a sample result or replay a journey
one step at a time; taking over exits replay. English, Spanish and both pseudo-locales
use local catalogs through `t()`; counts use `Intl`. Buttons, panels and semantic
tokens come from the existing design system.

From this worktree's repository root, with its own admin Vite preview running:

```powershell
$env:FU37_BROWSER_URL='http://127.0.0.1:14871'
pnpm exec vitest run --config apps/playground/prototype/0811/fu37d/vitest.config.ts
```

The render/store tests cover one-run starts, source saving, server prerequisites,
stop/failure, matching and mismatched proof, old responses, edit invalidation,
recording and all journeys in English and Spanish. Headless Chromium exercises
keyboard/touch and every saved state at 390/1440 widths in light/dark and four
locales, measuring targets, contrast, scrolling, overlap and overflow.

Build checks passed: 16 render/store tests and six Chromium tests (160 matrix
pages and 2,640 control measurements). Six negative controls each failed both
language regressions; the restored source passed. Playground coverage passed
73 tests at its floors; `src/redis-prefix.test.ts` (two tests) was excluded because
Redis is stopped. Admin coverage passed 37 tests at its floors. Both typechecks,
admin build, design lint and repository lint passed (three existing lint warnings
and the existing build chunk-size warning). No load failure needed a solo rerun.
The final targeted snapshot passed 20 scenes / 40 images; the full snapshot passed
570 scenes / 1,140 images, both with zero problems. Actual images covering all ten
states, both widths and light/dark were reviewed; full-page images remain ignored
under `prototype/snapshots/fa77ae9e/fu37-review-*`.

Shared registration files, authorized by the night-run exception, for host review:
`apps/playground/prototype/scenes.ts` and
`apps/playground/admin/src/prototype/views.ts`.

This drawing does not close FU28 or change its post-merge gate. It uses Take
snapshot and Record version; the host must reconcile the final FU28 wording
after its review. No environment contents or agent-readable settings are shown.

Founder look, independent risky check, critique and host final verification remain
pending. The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md)
says, "Do not run it on your own artifact in the same turn you built it."
The host can arrange that review after the owner sees the drawing. No approval
or change/version record outside the slice allowlist is created.

Proposed release note after approval and wiring: The studio offers Take snapshot
with clear prerequisites, stop and failed-scene retry, and enables Record version
only for passing proof of the displayed saved source and checkout.
