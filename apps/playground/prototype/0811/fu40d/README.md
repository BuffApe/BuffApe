# FU40d · recovery from refused operations, drawn

UX-006 drawing only: props-only `RecoveryView`, synthetic store and eight saved
states, with replayable retry/refusal, secret-skipping and outside-setup journeys.
No command, file operation, permission grant, credential setup or request runs.
The command, file and redacted output are made-up examples, not live findings.

Retry sends the identical already-allowed sample read operation. It remains
pending until a matching operation and attempt return a sample result. Refused
retries remain refused; stale or unrelated results cannot claim success.
Continue records unfinished work as skipped. File-scope, secret and unknown
refusals offer no retry authority. Private-setting targets stay redacted.
The setup example asks for the project's documented setup in the person's usual
terminal, then offers the same read retry; it has no setup action.

English/Spanish `t()` catalogs support both pseudo-locales; numbers use `Intl`.
Existing components and semantic tokens supply the look. Drawing controls sit
outside the proposed screen and explicitly identify synthetic outcomes.

From the repository root, with the admin development server running:

```powershell
$env:FU40_BROWSER_URL='http://127.0.0.1:14901'
pnpm exec vitest run --config apps/playground/prototype/0811/fu40d/vitest.config.ts
```

Browser tests use Playwright's headless Chromium: eight states at 390/1440,
light/dark, en/es/en-XA/ar-XB; measured targets, containment, overlap and text
contrast after scrolling each control into view. Keyboard/touch tests exercise
retry, repeated refusal, completion, skipping and all journeys.

Authorized shared registration files for the host's review:
`apps/playground/prototype/scenes.ts` and
`apps/playground/admin/src/prototype/views.ts`.

Independent risky review, owner look, critique and host final verify remain
pending. The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md)
says, "Do not run it on your own artifact in the same turn you built it."
No approval/version record is created outside this slice's allowlist.
Before wiring, reconcile the recovery with approved D1 and FU28/FU29; this
drawing does not reproduce their worktree/argument-order fixes or change policy.

Verification: 22 targeted/browser tests passed, covering 128 saved-state pages
and all three journeys. Seven temporary negative controls failed the intended
English/Spanish regressions; restored source passed all 16 render/store tests.
Eight images were reviewed across every saved state, both widths and modes.
Playground: 73 tests passed at its configured coverage floors; admin: 37 passed
at its configured floors. Two Redis-prefix tests were excluded because Redis
is stopped. No solo test rerun was needed. Both typechecks, admin build, design
lint and final repository lint passed (three existing warnings).

Targeted snapshot: 16 scenes / 32 images. Full snapshot: 566 scenes / 1,132
images. Both passed with zero problems; report, data and design JSON accompany
the drawing. Screenshots remain local and ignored.

Proposed release note after approval and wiring: Refused operations identify the
unfinished work and offer an allowed retry or a truthful way to continue.
