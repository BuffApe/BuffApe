---
name: verify-before-done
description: Check an implemented change with types, lint, tests, coverage, a build and screen reviews before reporting it done.
---

# Verify before done

Read the change's **done when** list and the repository's required checks.
Verify the exact revision and configuration being handed over.
Use the project's existing commands rather than introducing a parallel test setup.
Work within the requested check scope; report any required check left to another role.

## Choose the checks

Map each acceptance result to a test or a concrete review step.
Read the diff to find affected callers, interfaces and screens.
Include nearby tests that protect behavior the change could disturb.
Run narrow checks while working and the required final set before completion.
Avoid several heavy checks at once on a shared development machine.

The final set covers:

- Type checking of changed packages and callers that consume new contracts.
- Lint, formatting, file-size rules and import boundaries.
- Unit and integration tests with the project's coverage floors.
- The production build for each affected target.
- Screen and journey checks for changed UI and shared design rules.
- Upgrade or compatibility checks when other projects consume the change.

Use the actual package and target names in the report.
If the app has no screens, record that screen checks do not apply.
Do not invent a passing result for an unavailable tool or service.

## Check tests and coverage

Tests use made-up data, isolated storage and fake outside services.
Keep live AI and real customer data out of routine verification.
New behavior needs a test that fails without the change.
For access rules, prove both the allowed and refused cases.
For failure handling, prove the person or caller can recover safely.

Run tests with coverage using the existing per-package floors.
Do not lower a floor to hide a regression or count another package's tests.
When coverage rises, raise floors according to the project's policy.
If the project has no floors, report that gap; do not claim they passed.

For a failure, read the first useful error and fix its cause.
Rerun the failed check and any checks affected by the fix.
A known flaky test may be rerun alone once; report both outcomes.
Repeated retries until green are not proof that the defect is gone.

## Check every affected screen

Use repeatable saved states from the approved prototype or UI test setup.
Cover each affected screen in every supported theme and display mode.
Include supported languages, screen sizes, long text and mirrored layout.
For shared theme or component changes, include the screens that use them.

Check empty, loading, success, failure and denied states where they apply.
Inspect rendered images as well as the automated report.
Check contrast, clipped text, touch targets, labels, focus and keyboard paths.
Use at least 4.5:1 for normal text and 3:1 for large text.
Confirm displayed copy and dates follow the reader's language and locale.

Replay core journeys from their known starting states to their outcomes.
Try the failure branches and the way back, not just the happy path.
Compare the implemented screens with the person's approved version.
A new look needs a new review, even if its automated checks pass.

## Build and inspect the result

Run the project's production build, not only the development server.
Check that the output includes the needed files and excludes secrets and test tools.
Use the project's smoke checks against that output when available.
For migrations, run the prescribed rehearsal on disposable data.
For changed public interfaces, check dependent consumers and upgrade instructions.

## Report evidence

For each check, report the command, scope and actual result.
Include test counts and the relevant coverage summary when measured.
Save long logs to a file and cite the failing test or step.
Say **passed**, **failed**, **not run** or **not applicable**, with a reason.
Never write "should pass" in place of running a check.

Name remaining failures, skipped targets and checks owned by another role.
Do not call the work done while a required check is unaccounted for.
Keep the report tied to the revision checked; later edits may need checks again.

## With BuffCore

`pnpm verify` runs types, lint and tests with coverage floors; `ape build`
builds the selected target. `ape prototype snapshot` checks saved screen states
across modes and languages; inspect its report and screenshots before review.
