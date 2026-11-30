---
name: plan-a-change
description: Turn a product brief and user journeys into small changes with clear goals and checks before implementation.
---

# Plan a change

Use the project's existing planning files and conventions. If it has none,
keep a short brief, a list of journeys and a list of changes in the repository.
The plan should explain what a person can do when the work is finished.

## Start with the need

Read the brief and the part of the app this change affects.
Find the existing action, screen, test or service before proposing another.

The brief should answer:

- Who needs this, and what job are they trying to finish?
- What can they do today, and where does it fail them?
- Which surfaces matter: web, phone, console or another interface?
- What outcome would show that the change helped?
- What constraints apply, and what is outside this change?
- Which unanswered choices would change the work?

Record a missing answer rather than inventing a product promise.
Resolve choices that affect scope or safety with the owner before building.
For a small fix, a few sentences may answer all of these questions.

## Write the journeys

A journey is a path a person can try, from a known state to an outcome.
For each core path, write:

1. The person, their permissions and the state they start in.
2. Their actions in order, and what they see after each action.
3. The alternate routes and failures that change their next decision.
4. The end state, including how they know the action succeeded.

Include empty data, denied access and a failed request where they matter.
Name how a person recovers or goes back. Do not list every possible error.
Use made-up records that can later become repeatable prototype states.
A journey must be possible to replay; a list of screen names is not enough.

## Cut the work into slices

Put the smallest useful outcome first. Each slice has one job and can be
reviewed and tested without unfinished work from a later slice.
Write shared interfaces before work that depends on them.
List dependencies in order; do not let two slices guess the same contract.

Each change needs:

- A one-line goal in the user's words.
- The journey or journey step it makes possible.
- What it uses, what it adds and what it leaves out.
- The files or areas, screens, records and services it touches.
- Any earlier change it needs.
- A **done when** list of observable results and the checks that prove them.

For example:

> Goal: A member can save a draft and return to it later.
> Done when: A saved draft reopens with the same text; another member cannot
> read it; a failed save keeps the text and offers a retry.

Name the actual test commands from this project alongside those results.
Avoid checks such as "works well" or tasks such as "finish the backend".
Split a change if its goal needs several unrelated outcomes to explain it.

## Order the work

For a screen or look change, plan the design rules and working prototype
before the real data and actions. A person approves the look before wiring.
For a change without screens, record why that step does not apply.
Keep a refactor separate from a behavior change so each has clear proof.

Prefer existing code and the fewest moving parts that meet today's need.
Do not add a service, setting or package for a possible later use.
Record a public contract change with its upgrade steps.

## Hand over a buildable change

Read the goal against the brief and replay the written journey once.
Check that every acceptance result has a way to prove it.
Report the slices, their order, the checks and any unresolved owner choice.
Update the plan when the prototype exposes a missing step.

## With BuffCore

`ape change <id>` shows a change and what it touches; `ape change <id> --check`
runs its declared checks. Keep the brief and journeys beside the change files
so planning and implementation use the same source.
