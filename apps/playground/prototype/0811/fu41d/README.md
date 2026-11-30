# FU41d · release prerequisites, drawn

UX-074 drawing only. `ReleaseView` takes props; the local store, ten saved states
and two replayable journeys contain synthetic facts. No fetch, command, deploy
callback, approval writer or production gate is connected.

The first unmet prerequisite explains the next action. The complete list remains
visible, including release rights, destination, domain, main checks, post-merge
snapshot and form review. Unknown proof never reads as passed. Proof for another
commit cannot unlock the decision. Editing either form value clears its review
and previous sample decision. Ready waits for the person's explicit action;
the feedback records a sample decision only, never a deployment.

The snapshot fixture mirrors FU28's `SnapshotGate` commit/state facts, read from
`fu28/check-env` without changes. Main check states reuse `CommandRun`'s type.
The host must reconcile these future inputs with FU28's final live gate before
writing a wiring brief. Domain-only validation here illustrates the proposed
form; it is not a new production address contract or proof of a server refusal.

All words use English/Spanish catalogs and `t()`, with both pseudo-locales.
Step counts use `Intl`; components and semantic tokens supply the look.
Drawing controls are outside the proposed screen and explicitly marked.

With the admin server running, from the repository root:

```powershell
$env:FU41_BROWSER_URL='http://127.0.0.1:14901'
pnpm exec vitest run --maxWorkers 1 --config apps/playground/prototype/0811/fu41d/vitest.config.ts
```

Authorized shared registrations, for the host's review:
`apps/playground/prototype/scenes.ts` and
`apps/playground/admin/src/prototype/views.ts`.

Founder look, independent risky review, critique and host final verify remain.
The [critique skill](../../../../../.claude/skills/ape-critique/SKILL.md) says:
"Do not run it on your own artifact in the same turn you built it."
No approval or production fix is claimed. The slice allowlist excludes the
shared changelog; proposed note after approval and wiring: Release names every
missing prerequisite and waits for a person's decision when all are met.
