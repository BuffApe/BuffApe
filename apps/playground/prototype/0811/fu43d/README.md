# FU43d: installed and usable here, drawn

The drawing's slice checks and snapshots are complete; see
[VERIFICATION.md](VERIFICATION.md) for results, artifacts and remaining review.
Production discovery remains unwired. No approval is inferred from green checks.

An isolated proposal for missing CLI, desktop app reported but CLI unavailable,
native Windows setup, a WSL alternative, ready, rechecking and failed recheck.
Desktop detection stays unknown. The desktop-only fixture is a person's report,
never evidence from a guessed executable path or an implemented probe.

The view receives props and callbacks. The store is synthetic and in memory:
route selection, rechecks, injected results and sample assignment only. Setup
cannot receive work; a failed recheck retains the saved choice. Changing the
environment invalidates readiness. There is no filesystem reader, installer,
elevation, sign-in, launch, fetch or credential action. Windows guidance explains
the person's administrator step outside the studio and return/recheck. WSL
guidance requires opening the product/studio in that environment, then checking
there. No supported executable location or installation command is invented.

Drawing controls sit outside the proposed view. Select a saved state or replay
the native retry and WSL journeys. A manual recheck remains pending until the
reviewer injects its result through the drawing controls. No real probe runs.
English/Spanish use t(), counts use Intl, pseudo-locales are enabled, and styles
use existing semantic tokens and components.

From the repository root, with the admin development server running:

```powershell
$env:FU43_BROWSER_URL='http://localhost:8501'
pnpm exec vitest run --config apps/playground/prototype/0811/fu43d/vitest.config.ts
```

Browser checks use Playwright's headless Chromium, keyboard and touch. They
measure all seven states in en/es/en-XA/ar-XB, light/dark, 390/1440: at least
44 px targets, readable text, disjoint content bounds and no horizontal overflow.
They also replay the journeys, check saved choice retention and blocked
assignment, and assert no mutation requests or sign-in/install controls.

Existing shared registrations (unchanged in this continuation):
- apps/playground/prototype/scenes.ts
- apps/playground/admin/src/prototype/views.ts

Independent critique and owner look remain pending, as the brief requires.
After the look, discovery needs a separate brief backed by a verified supported
executable location. The proposed changelog sentence is in VERIFICATION.md.
