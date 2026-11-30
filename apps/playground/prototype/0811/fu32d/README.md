# FU32d · one delegated choice

An isolated drawing for UX-005, extending D2. No production parser, agent, permission, approval
or saved level is wired. The approval level stays Guide in every mock transition.

`FU32Questions` is the working drawing. Its panel selects six saved states and replays two
journeys, one action at a time. Choosing a question returns a deterministic in-memory suggestion;
the pending and failed seeds show the waiting and retry paths. Answer and Change focus the local
chat composer. All content is synthetic; reloading discards it.

Repeating Answer in chat for the selected question keeps its unsent draft. Selecting a different
question starts a blank answer so the previous question's text is not reused.

The twelve `0811-fu32d-*` scenes show those states at 390 and 1440 pixels. The scene module also
registers a four-step review flow. Local catalogs support English, Spanish and pseudo-locales.

From the repository root:

```powershell
pnpm exec vitest run --config apps/playground/prototype/0811/fu32d/vitest.config.ts
$env:PROTOTYPE_CHOICE_BROWSER_URL='http://localhost:14811'
pnpm exec vitest run --config apps/playground/prototype/0811/fu32d/vitest.config.ts
```

The optional browser tests use Playwright's headless Chromium and the running admin prototype.
They check keyboard/touch activation, focus, choice isolation, targets and overflow in both
languages and widths. Snapshot checks cover every mode and language.

Host review: the only shared registrations are `prototype/scenes.ts` and
`admin/src/prototype/views.ts`. Critique and owner approval are pending; no look is approved
and UX-005 is not claimed fixed in production. The critique skill prohibits same-turn self-review.

Proposed release note after approval and later wiring: “Open questions omit empty prose and let
you delegate one choice without changing your approval level.”
