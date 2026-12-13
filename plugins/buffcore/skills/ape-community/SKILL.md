---
name: ape-community
description: "BuffCore's three optional questions (usage sharing, the letter, the star) and problem reports about BuffCore itself. Use when an app first runs, ape shows its community cue, or an ape command fails."
---

# The community questions and problem reports

BuffCore asks the people who build with it three optional questions, and takes reports of its own bugs. You pass the questions on; the person answers. Nothing is sent, signed up for or turned on without their own yes.

## When

- Once, at a natural pause after the first running app: `ape dev` printed its ready line and the app answers, or the preview shows it. `ape dev` then prints a one-line cue, and `app_inventory` carries it as `communityCue`, until all three have an answer.
- Never during a failure, a stuck step or a person's own question: wait for the next pause.
- Never again once a question has an answer. `ape usage`, `ape letter` and `ape star` record each answer on this computer; the cue stops by itself.

## The one message

Put all three in one short message, in neutral words, each one optional:

1. **Usage sharing.** Run `ape usage sample` first and show what it prints: the kind of events that would be sent (choices, counts and versions; never code, names or paths). Say that `ape usage log` shows everything sent, as it is sent.
2. **The letter.** An occasional email about new versions. Their email goes to the project's home, which sends a confirmation link; nothing starts until they click it.
3. **The star.** The repository link, as `ape create` printed it (the `repository` field of `node_modules/@buffcore/cli/package.json`): a star is their own click on GitHub.

## Record each answer

| Answer | Command |
|---|---|
| Usage sharing yes / no | `ape usage on` / `ape usage off` |
| The letter, with their email / no | `ape letter <email>` / `ape letter no` |
| Starred (or already had) / no | `ape star done` / `ape star no` |

`ape usage on`, `ape letter` and `ape report send` (and the `report_send` tool, in Claude Code) are on your agent's "always ask" list (`ape agents write`): your agent's own prompt shows the exact command, and the person approves it there too. Never work around that prompt. `ape usage off` never asks.

**In the studio's own agent turns you cannot run them:** the studio refuses `ape usage on`, `ape letter`, `ape report send` and the report tools there. Its limits stop the ordinary forms, not an agent set on getting around them; never try to. Point the person to the studio instead: the heart for the letter and the star, Usage data under Settings for sharing, the flag in the top bar for a report.

Never star for the person, even where the GitHub CLI could: run `ape star done` only after they say they starred.

## A problem report

When an `ape` command fails in a way that looks like BuffCore's own bug, not the product's code (`ape-diagnose` sends you here once the cause is in BuffCore):

1. Offer a report in one line. Without a yes, stop.
2. Draft it with `report_draft` (or `ape report draft`): what happened and what they expected, in words they agreed to. It is cleaned and saved in `.ape/reports/`; nothing is sent.
3. Show the whole draft, every detail line, as the tool returned it. They may remove lines or change the words: draft again.
4. Send it only on their yes, with `report_send` and the draft's id (or `ape report send`). `report_send` refuses an id that `report_draft` did not save in this `ape mcp` run.
5. Pass on the report's number and the GitHub link it returns.

## Honest limits

- No agent can be forced to pass the questions on: the studio's heart and the cue ask too.
- A yes in chat is only as strong as the agent relaying it. That is why the "always ask" rule and the letter's confirmation email sit underneath.
- Whether a star happened can't be checked: `ape star done` records what the person said.
- A picture in a report shows the app's page, not the agent's chat.
