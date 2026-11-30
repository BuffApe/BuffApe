# FU48d: tabs and sorting targets

An isolated drawing for UX-047. The production Tabs, DataList, Work page and tokens are unchanged.
All actions use synthetic in-memory records. No request, provider or agent is called.

Open any `0811-fu48d-*` scene. Short labels, long labels and unavailable tabs each have
390 and 1440 px scenes. The drawing controls change seeds and replay the tab/sort journey.
Tab arrows, Home and End skip the unavailable History tab; sort headings toggle order.
Labels wrap inside targets sized with `--control-lg` in both dimensions.
Sorting compares translated labels with `Intl.Collator`.

Run `pnpm exec vitest run --config apps/playground/prototype/0811/fu48d/vitest.config.ts`
from the repository root. Set `FU48_BROWSER_URL` to this worktree's admin server to include
headless Chromium checks. Browser tests cover all four locales, all three modes and both widths,
including an in-memory counterexample at the audited 38/14 px heights.
They measure 10 named tab/sort targets per state, check text bounds and tab collisions,
and hold all visible text (including selected and disabled labels) to rendered contrast checks.
The browser run saves per-locale measurements and full-page review images beside the snapshot.

The owner's look and an independent critique are pending. The critique skill says:
“Do not run it on your own artifact in the same turn you built it.” No approval is claimed.
Suggested future changelog sentence: “Draw a larger tab and Work sort target density for review.”

Verified 2026-11-10:
- Slice tests: 17 passed with headless Chromium enabled; 72 states (390/1440, three modes,
  four locales, three seeds). 720 named targets plus 288 drawing controls met 44×44;
  the smallest named target was 52×52. Long text stayed inside its targets, tabs did not
  overlap, sorting and keyboard selection worked, and rendered contrast passed.
- Scoped snapshot: six scenes, 12 screenshots, zero problems. The first run exited
  without an error detail before saving a report; one solo JSON rerun passed in 32 seconds.
  Report, data, design, per-locale measurements and review images are in
  `prototype/snapshots/fa77ae9e/`. All 72 full-page images were reviewed in contact sheets,
  with long Spanish and pseudo-locale phone views also inspected at full size.
- Playground typecheck, design lint and the slice's Biome check passed. Full verification
  and the full snapshot remain with the reviewer, as requested.
- Dev API/admin/app answered on 8500–8502. The worker exited because `buffcore_jobs`
  is absent; no database repair or migration was attempted. The scenes use no backend actions.
  All started processes were stopped; ports 8500–8502 are free and no worktree Node process remains.

A critic should inspect the extra vertical space from long phone tabs, the sort headings'
wrapping and alignment, and the selected/unavailable distinction in dark mode. Founder
approval of this density is still pending; this drawing does not fix production UX-047.
