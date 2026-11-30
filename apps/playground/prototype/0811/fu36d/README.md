# FU36d · development levels, drawn

An isolated drawing for UX-055 and UX-065. The view receives props and callbacks;
the small store, saved states and replayable journeys are synthetic. Nothing calls
level routes, changes policy, writes a file, creates a signature or runs an agent.

The four choices use BC-D44 and WORKBENCH.md: Autopilot, You drive, Review and Lead.
Each has a visible description. Selected, saved and effective levels are shown
separately. An upgrade stays pending until the level-only sample commit succeeds.
A refused upgrade keeps the earlier effective level. A downgrade applies immediately,
including after refusal; retry only saves that same level choice. A pending choice
cannot be replaced mid-save, and a late result from an older save is ignored.

Brand and Prototype promises follow the effective level. Autopilot can choose and
approve before production; You drive proposes and waits, with Choose for me for one
choice; Review completes a step before asking; Lead drafts on request. Named-person
approval rules still need their named people and rights. Release, deployment, money
and production actions always wait for a person. The drawing offers no approval door.
These explanations are the wording reference for FU47d's later disabled-control drawing.

Nine saved states cover all four levels, upgrade pending/saved/refused, and downgrade
pending/refused. Each has phone and desktop scenes. Three interactive journeys replay
upgrade, refusal/retry and immediate downgrade. The drawing controls sit outside the
proposed view; a person can take over at any step. English, Spanish and both pseudo-locales
use local catalogs through `t()`. Journey counts use `Intl`. Existing buttons, panels
and semantic tokens supply the look.

From the repository root, with this worktree's admin Vite server running:

```powershell
$env:FU36_BROWSER_URL='http://127.0.0.1:14861'
pnpm exec vitest run --config apps/playground/prototype/0811/fu36d/vitest.config.ts
```

Render/store tests cover the four levels, all pairs of transitions, pending and refused
upgrades, immediate downgrades, retry, late responses, approval language and journey replay
in both languages. Chromium tests inspect every saved state at 390 and 1440 widths in
light/dark and four locales, with contrast, scrolling, 44 px controls and overlap checks.
Keyboard/touch tests cover the save boundary and replay all journeys. Three negative
controls remove upgrade gating, Autopilot design language and refusal handling separately;
each fails the intended regressions before the original source is restored.

Build checks: 22 render/store and six Chromium tests passed; the browser matrix covers
144 pages and 2,400 button measurements. Negative controls produced eight, four and ten
failing tests respectively, with both languages covered. The restored source passed.
Playground coverage passed 73 tests at its configured floors; its two Redis tests were
excluded because Redis is stopped. Admin coverage passed 37 tests at its configured floors.
Both typechecks, admin build, design lint and repository lint passed (three existing lint
warnings and the existing build chunk-size warning). No load-like test failure needed
a solo rerun. The snapshot's report is the separate evidence for every scene's checks.
The targeted snapshot passed 18 scenes / 36 images; the full snapshot passed 568 scenes /
1,136 images, both with zero problems. Images covering all nine states, both widths and
both modes were reviewed. Additional ignored full-page phone images are `fu36-final-*.png`.

Shared registrations authorized by the night-run exception, for host review:
`apps/playground/prototype/scenes.ts` and `apps/playground/admin/src/prototype/views.ts`.

Founder look, independent risky check, critique and host final verification remain pending.
The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md) says,
"Do not run it on your own artifact in the same turn you built it."
No self-critique or approval is claimed. No change/version record is created outside
the allowlist. The snapshot commit is for the owner's look before later wiring.

Proposed release note after approval and wiring: Development levels explain their choices,
distinguish a pending or refused save from the effective level, and describe Brand and
Prototype approvals according to that level while keeping person-only approvals clear.
