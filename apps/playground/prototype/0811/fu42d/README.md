# FU42d: Brand save warning, drawn

This isolated proposal stacks the action below the warning on a phone, with
wrapping file paths. At desktop width the icon, content and action retain their
hierarchy. All fixtures are synthetic; the view receives props and callbacks.
The local store only opens a file preview and returns to the warning. It never
saves, commits, approves or publishes anything. Review-before-save wording is
consistent with FU35d; this slice does not add its save flow or edit its files.

English and Spanish catalogs use t(), both pseudo-locales are enabled, counts
use Intl, and all styling uses existing semantic tokens and components.
The drawing controls live outside the proposed Brand screen. A replay walks
warning -> file review -> warning, or a reviewer can select either saved state.

Run the local tests from the repository root with the admin server running:

```powershell
$env:FU42_BROWSER_URL='http://127.0.0.1:14911'
pnpm exec vitest run --maxWorkers 1 --config apps/playground/prototype/0811/fu42d/vitest.config.ts
```

The browser tests measure the long title, file list, explanation and action
separately at 390 and 1440, in light/dark and en/es/en-XA/ar-XB. They check
stacking on phone, the desktop row, readable text, targets and page width.
Keyboard and touch replay the sample without mutation requests.

Authorized shared registrations for the host's review:
- apps/playground/prototype/scenes.ts
- apps/playground/admin/src/prototype/views.ts

Independent critique and owner look remain pending. The
[critique skill](../../../../../.claude/skills/ape-critique/SKILL.md) says:
"Do not run it on your own artifact in the same turn you built it."
No version approval or production fix is claimed. The host runs final verify
before merge and reconciles this card with FU35d before any wiring brief.

Proposed changelog sentence after approval and wiring: Brand's save warning
stacks its action and wraps long file paths at phone width.
