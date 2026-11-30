# FU35d · a reviewed file set, drawn

An isolated drawing for UX-071, UX-066 and UX-062. No production save, git index, hook,
snapshot, version or approval operation runs. All files and fingerprints are synthetic.

The proposed policy is an explicit file set reviewed by the person, not every changed file.
The sample includes a modification, a legitimate new view and a deletion. Scratch notes and
unrelated local work stay outside the save and are never deleted. Checkboxes let a person
adjust the proposed set. Confirmation binds exactly that selection and source revision;
changing either invalidates the review. The drawing does not guess a production classifier.
Later wiring must preserve the person's staging and validate the real source fingerprint.

Ten named states cover preview, reviewed, changed preview, saving, refused hook, retry,
unavailable list, stale snapshot, saved and the snapshot door. The refusal names a safe synthetic file and a
specific transient read failure; retry runs the sample check again. Editing after refusal
requires a new review. An unavailable list offers reload without asking to review invisible
files or implying zero. A changed source ignores late old-save results. No sample commit is
claimed until a successful completion action. Stale proof blocks version recording and opens
a snapshot door. That door refreshes sample proof only; a recorded sample version still
needs a person's approval. It creates no real evidence or version file.

The pure store, seeds and three replayable journeys share the interactive scene app. A person
can replay review/save, refusal/retry or fresh-snapshot/version, then take over. Drawing
controls are outside the proposed save view. Twenty scenes cover phone and desktop frames;
local catalogs cover English, Spanish and both pseudo-locales. Numbers use Intl. File paths
and sample identities are literal data. Existing panels/buttons and semantic tokens supply
the look. FU42d retains ownership of the later narrow-card layout comparison.

From the repository root, with this worktree's admin Vite server running:

```powershell
$env:FU35_BROWSER_URL='http://127.0.0.1:14825'
pnpm exec vitest run --config apps/playground/prototype/0811/fu35d/vitest.config.ts
```

Eighteen render/store tests cover reviewed subsets, new/deleted files, source and selection
changes, late results, refusal/retry, unknown/zero, stale proof and journey replay in both
languages. Six Chromium tests cover 160 saved-state pages across four locales, two widths
and two modes; all buttons and checkbox labels have 44 px targets, text passes contrast as controls scroll into view,
and controls do not overflow or overlap. Keyboard/touch tests run all three journeys and
exercise selection, retry, source edits, snapshot return and unavailable-list recovery.
They write ignored full-page review PNGs beside the snapshot. Three negative checks remove
fingerprint matching, stale-proof blocking and hook refusal separately: each produces two
intended failing regressions. The real source is restored and the positive tests pass.

Shared registrations authorized by the night-run exception, for host review:
`apps/playground/prototype/scenes.ts` and `apps/playground/admin/src/prototype/views.ts`.

Founder look, independent risky check, critique and host final verification remain pending.
The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md) says,
"Do not run it on your own artifact in the same turn you built it."
No self-critique or approval is claimed; no change/version record is invented outside the
allowlist. The host can use the snapshot commit for the owner's look before later wiring.

Proposed release note after approval and wiring: Prototype saves show the reviewed files,
exclude unrelated work, explain a refused check and require fresh snapshots after source changes.
