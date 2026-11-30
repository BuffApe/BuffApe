---
name: prototype-first
description: Make a working prototype on sample data and get a person's approval before building new screens or changing their look.
---

# Prototype first

Use this for new screens, changed journeys or a changed look.
Read the brief, journeys and existing design rules before drawing a screen.
Use the project's current UI tools; a new prototype framework is rarely needed.

## Agree on the look and words

Keep a short design note with the audience, direction and voice.
Name the color roles, type, spacing, layout, motion and shared controls.
Use the existing theme and components where they fit.
If a needed shared control is missing, make and review it before its screens.
Show its states together so later screens use the same behavior.

Keep raw color, font and spacing values in the theme.
Screens use named roles such as page background, body text and main action.
Words follow the product's voice, including empty states and failures.
Route displayed copy through the project's translation function or equivalent.
Use locale-aware dates, numbers and amounts, even with sample data.

## Make one working app

Use the real views with a small store of made-up records and local actions.
Keep views as inputs in and UI out; connect data and effects separately.
Use the same views in the finished app after approval.
Avoid a gallery of disconnected pictures when the journey needs interaction.

Give the prototype:

- Named starting states that reset to the same sample records each time.
- Actions that update the store and lead to the next real screen.
- Replayable journeys matching the written paths and important branches.
- A way for a reviewer to take over and continue from any step.
- Saved screen states for repeatable screenshots and later comparison.

Keep the review controls outside the product's own interface.
Do not connect real accounts, live payments or personal data to the prototype.
Use the data shapes the build will need, without inventing future fields.

## Cover the states that matter

For each changed screen, include the relevant states:

- Empty, one item, many items and long text.
- Loading, success and failure with a way to recover.
- Signed out, signed in and denied access.
- Slow or unavailable service when the journey depends on one.

Try every supported theme, display mode, language and screen size.
Use expanded text to expose clipped labels and mirrored layout where needed.
Check keyboard navigation, visible focus, labels and touch targets.
Check text contrast as actually drawn, including disabled controls.
Use at least 4.5:1 for normal text and 3:1 for large text.

## Check and review

Replay each core journey from a reset state to its end state.
Run the project's visual and accessibility checks, then inspect the images.
Check changed states while working and the complete affected set for review.
Keep the reports and sample data tied to the exact source revision reviewed.

Have a reviewer try the working app and cite concrete problems:

- Does the direction and voice hold across all states?
- Is the next action clear, with a readable order of information?
- Are alignment, focus, long text and small screens handled?
- Do the journeys and their failure routes actually run?
- Does any distinctive detail help the person do their job?

Record what to keep and what to fix, with the screen and step as evidence.
Fix blocking issues and repeat the affected checks before asking for approval.
An automated review is advice; it cannot approve its own work.

## Get approval, then build

A person tries the prototype and approves a named revision and its report.
Record who approved which version using the project's review process.
Wait for that approval before wiring the new screens to real services.
If approval already covers this exact version, use the recorded decision.
Later changes to the look or journey need another review of those changes.

Build to match the approved views, records and actions.
Keep the approved version available for comparison during implementation.

## With BuffCore

`ape design check` checks the design rules; `ape prototype snapshot` checks
saved states across modes and languages. `ape prototype version <id>` records
the version for a person to approve; `ape prototype data --check --change <id>`
compares the build's data with that approved version.
