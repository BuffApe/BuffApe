# FU43d verification

Completed 2026-11-10 on `0811/fu43d`, HEAD `dc97992e`, with the uncommitted
slice edits included. This verifies an isolated drawing, not production discovery.

- Kept the seven saved states and both replayable sample journeys.
- Fixed selecting native Windows from missing/desktop-only: it now opens setup
  guidance without making the agent ready or losing the saved choice.
- Slice tests: **20 passed**, including six headless Chromium browser tests.
  The added native-transition regression failed in both languages with the old
  transition restored, then passed with the fix. No tests were skipped in the
  final run (`FU43_BROWSER_URL=http://localhost:8501`).
- Browser checks covered **112 configurations**: seven states, 390/1440 px,
  light/dark, en/es/en-XA/ar-XB. Checks covered readable text, 44 px targets,
  overflow/overlap, keyboard/touch journeys, saved-choice retention, blocked
  assignment and absence of mutation requests, credential fields or live setup
  actions.
- Ran `pnpm ape prototype snapshot --scene '0811-fu43d-<state>-<frame>'`
  separately for all **14 scenes**, serially: **all passed, zero findings**.
  The cumulative slice report contains **28 screenshots** and all four locales;
  both modes were checked. Each command's final eight log lines were reviewed.
- Report, data and design: [`../../snapshots/dc97992e/`](../../snapshots/dc97992e/).
  Screenshots remain ignored. Full-page browser images for all 112 configurations
  are in `../../snapshots/fu43d-review-dc97992e/` (also ignored).
- Visually opened the missing CLI at 1440/light, desktop report at 390/dark,
  Spanish native guidance at 390/dark, and ready at 1440/dark. Text, state
  distinctions and disabled assignment were readable; no visual fixes needed.
- Playground typecheck, playground admin typecheck, design check, and scoped
  Biome check passed. No full playground suite or repository snapshot was run,
  per the host's scope; integration checks remain the host's work.

The development database reported the expected sign-in schema mismatch and a
missing jobs table in its worker. The drawing uses neither; no database repair,
agent launch, installation, elevation or credential change was performed.

Cleanup: per-scene logs removed; the development stack and all processes started
for this continuation stopped; ports 8500, 8501 and 8502 confirmed free.

For the fresh critic: review the distinction between missing CLI and a person's
desktop report, the external administrator/sign-in wording, Windows/WSL context,
failed-recheck choice retention, and the separation of drawing controls.
Founder wording/state approval remains pending. Discovery needs a later brief
after a supported executable location is verified. No commit or push was made.

Proposed CHANGELOG sentence: Added an unwired agent setup drawing covering missing
CLI, reported desktop app, external Windows/WSL setup and saved-choice rechecks.
