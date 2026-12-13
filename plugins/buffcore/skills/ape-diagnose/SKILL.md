---
name: ape-diagnose
description: "Diagnosing a bug: a failing command first, a cut-down case, hypotheses, tagged logs, a regression test. Use when something is broken, an error repeats, or recent_errors shows a group."
---

# Diagnose a bug

A gated loop: each gate ends with something you can check, and the next starts only when it holds. Work on the development server with seed data and sandbox keys, never on production.

## Where the bug is seen

- From the running product: the `ape mcp` tool `recent_errors` lists the recent error groups (scrubbed), each with its id, where it happened, how often, since when and its latest stack. Pick the group the report points at.
- Once you know which group it is, `change_from_error` with that `group` (or `pnpm ape change new --from-error <group>`) writes the `fix` change file in `plan/changes/`; build the fix on that change's branch (`ape-plan-change`). A second ask for the same group returns the same file.
- When the cause is in BuffCore itself (an `ape` command or an `@buffcore` package), not the product's code: offer a problem report as `ape-community` says.

## The gates

1. **A command that fails because of the bug.** First write the one command that shows it: a test (`pnpm --filter <package> test -- <file>`), a script or a request that fails now. No guessing at causes before it exists. Done when the command fails, and fails for this bug, not for another reason.
2. **Cut the case down.** Remove data, steps, screens and settings one at a time while the command still fails, until every part left matters: take any one away and it passes. Done when the case is that small and still fails.
3. **Three to five hypotheses that can be proven wrong.** Write each with the check that would prove it wrong (a value to print, a line to step over, an input to change), then run the checks, cheapest first. Drop each one its check rules out. Done when one hypothesis has survived its check and the others are ruled out, or you have written the next round of three to five.
4. **Debug logging with one prefix.** Every line you add to look inside is tagged with the same prefix, such as `[diag-C-031]`, so removing them all is one search. Done when a search for the prefix finds none of them before you commit.
5. **A regression test that fails before the fix and passes after.** Turn the cut-down case into a test beside the code. Run it without the fix (it fails), then with it (it passes). Done when both runs are seen and the change's `doneWhen` checks pass (`pnpm ape change <id> --check`).
6. **Secrets redacted in anything quoted.** In the change file, a commit message, a report or a test fixture, quote logs, stacks and requests with tokens, passwords, keys, cookies, email addresses and phone numbers replaced by `<redacted>`; refer to a person by ID only. Done when nothing quoted holds a secret or a person's details.

When the loop needs the owner (a behavior the brief does not settle, or a fix that changes what people see), ask in a round, as `ape-plan-change` says under "Questions in rounds".
