# The live lane for ACP agents

An opt-in check that a real ACP agent works through the studio's own bridge. It never runs in
`pnpm verify`. It costs tokens on the account the agent is signed in to.

```sh
APE_ALLOW_LIVE_AGENT=1 node packages/cli/scripts/live-acp/run.ts <agent-id> [--out <folder>]
```

- `<agent-id>` is an ACP row of the agent table (`packages/contracts/src/modules/agent-rows.ts`).
  Install the agent and sign in to it first, in a terminal, the way its row says.
- `APE_LIVE_TOKEN_CAP` (default 300000): the run stops once the tokens the agent reports pass it.
- `--fake` runs the lane's own fake agent instead (`fake-agent.ts`), with no flag needed: the
  hermetic tests use it.

It makes a throwaway toy project (a temp folder with `git init` and `hello.txt`), then runs three
turns in one session, each limited to 5 minutes:

1. Edit `hello.txt`, at the agent's asking mode. An edit inside the toy folder is allowed once;
   anything else is rejected once. An agent that edits without asking is reported "did not ask".
2. A second turn in the same session; the report says whether it was resumed, loaded or new.
3. A long count, stopped after the agent's first update; the bridge must end within its grace and
   leave none of the agent's processes behind.

It prints a short report and keeps each turn's record, scrubbed (the toy and home folders, the
user and machine names, emails and long token values replaced or removed), with a `summary.json`,
under `<out>/<agent-id>/`. The default `<out>` is `packages/cli/src/test/fixtures/acp-live`, which
`src/acp-live-replay.test.ts` replays. If the repository's secret rules flag anything, nothing is
saved. Read the files before committing them.

Files: `run.ts` (the command), `lane.ts` (the turns and their judging), `turn.ts` (one bridge turn
and the permission answers), `toy.ts` (the toy project, the spec from the table row, the version),
`scrub.ts`, `save.ts`, `fake-agent.ts`.
