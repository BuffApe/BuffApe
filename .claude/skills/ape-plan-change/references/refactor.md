# A refactor

`type: refactor` changes how the code reads, never what it does. Its proof runs later, in a build turn or by the person: `pnpm ape change C-012 --check` on a refactor first proves the behavior unchanged against its base (its merge base with `main`, or `--base <ref>`), then runs `doneWhen`:
- `ape manifest --json` is identical, and so is every route's schema and every package's exports;
- no migration added or changed;
- no more files over the size limit, no more reaches past a boundary;
- `pnpm test` passes, and no package's coverage falls below the base's.

It checks the base out in a scratch worktree and installs it, then runs the tests on both, so it takes a while. Since it runs the tests, `doneWhen` can be `pnpm typecheck` and `pnpm lint`. A failing part names where it changed (`changed at identity.get_me GET /v1/me.response…`): put that part in a change of its own.
