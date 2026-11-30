# FU49d verification · 2026-11-10

Drawing only; the existing store, states and replay are retained. No production contracts,
shared registrations, database tables or snapshot/browser code were edited.
The orientation control now sits immediately before the selected scene's frame.
Wrapped headings use their semantic line-height tokens. Tests retain journey step 2
through scene, surface and device changes, and check heading spacing and control placement.

- Slice tests: **25 passed**, including all six browser tests (Playwright headless Chromium).
- Layout matrix: 390 and 1440, light/dark, en/es/en-XA/ar-XB; long/empty in both orientations.
  All 128 state/orientation combinations passed; 2,144 button targets measured at least 44 px.
- Playground typecheck: passed. Playground design lint: passed (24 files).
- Biome: all 12 drawing source/config/test files passed.
- Snapshot: **12 scenes, zero findings**, at 390 and 1440; playground theme in light,
  dark and contrast, all four locales. Each of the 12 per-scene CLI commands passed.
  [Report](../../snapshots/fa77ae9e/report.json), [data](../../snapshots/fa77ae9e/data.json),
  [design](../../snapshots/fa77ae9e/design.json); 24 viewport PNGs stay local.

The wildcard command was attempted, but could stall without writing a report. One run
exited 0 after “Warming admin…” with no report. Vite logged exactly:
`TypeError: Failed to fetch dynamically imported module: http://localhost:8501/src/prototype/index.tsx?t=1794359841022`.
After restarting the stack, the same error named `/src/prototype/index.tsx` without the query.
Its automatic retries recovered 11 scenes, then the last scene stalled in a browser evaluation.
That run was stopped. Running the same 12 scenes serially with `--scene <key>` succeeded;
the final CLI-generated report preserves all 12 entries (its `scene` names the last invocation).
The initial browser attempt also had one 30-second `main h1` load timeout; the final
25-test run passed. No loader/browser repair or database repair was attempted.

Inspected 390/1440 images, including long and empty scenes, desktop, Spanish contrast,
expanded text and RTL. Fixed cramped heading lines and moved rotation beside the frame.
Full-page companions are `fu49-review-*.png` beside the report: 12 saved-state captures
plus five orientation/locale examples. From the worktree root, `pnpm exec tsx apps/playground/prototype/0811/fu49d/review.ts`
regenerates the 12 companions while the stack runs.

The missing worker job table and sign-in schema warning were ignored as instructed.
All started processes were stopped; `ape stop` confirmed workers included, ports 8500–8502
were free, and no Node process for this worktree remained. No full suite or full snapshot ran.
No packages installed, commits made or pushes performed.

Critic focus: control/frame relationship, long/empty scrolling at 390, remembered tablet
orientation after desktop, app/console context and journey continuity. No critique performed;
owner review and host integration checks remain pending. No open implementation questions.

Proposed CHANGELOG: “Added a tablet-orientation drawing for review, with portrait and landscape
controls beside the scene frame and persistent orientation and journey step.”
