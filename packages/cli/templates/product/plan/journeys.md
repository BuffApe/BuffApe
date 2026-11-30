# Journeys: {{name}}

The paths a person actually takes, written before the prototype. The process is in BuffCore's
`docs/PROCESS.md`; this file is stage 2. Each journey becomes a script in the prototype and a test
later.

## The people and their states

<Who uses the product, what state they arrive in, and what changes for them. Include the person who
is signed out, the one with nothing yet, the one returning, and the one whose last action failed.>

## Core paths

Each row is a journey. Keep the happy route on its own row; put a branch on the row below it when it
changes what the person decides.
Start with a moment in a normal day, such as "8:00, a customer calls." Follow what the person does
from that moment until the job is done, showing what the brief says they replace or keep using.

| # | Journey | Actor | Base state | Steps | Branches and failures | End state |
|---|---|---|---|---|---|---|
| J1 | <8:00, a customer calls> | <member> | <ready to take calls> | <answer → follow up> | <the call is missed> | <the question is answered> |
| J2 | <The next moment in the day> | <owner> | <returning> | <…> | <…> | <…> |

## The states

<The named states the prototype needs: empty, one, many, long, error, offline, slow, signed out,
permission denied, and the product's own. Each is a seed of the data, a screen and a session.>

## What the prototype must show

- <The screens and the states where the journey can go wrong.>
- <The data that proves the screen is real: counts, names, dates, amounts.>
- <The actions that must change something, not just look right.>

## The machine

The prototype's `prototype/journeys.ts` mirrors this file: a base state, the actions and the screen
for each step, so the panel can play it and the tests can replay it. A journey that cannot be
replayed is not a journey yet.

The template starts with **First run** (correct a wrong password), **Your language** (Home →
Settings → Spanish → Home), and **Messages and balance** (review activity, send to people who
opted in, then add a credit). Replace them with the product's own as this file fills in.
`prototype/seeds.ts` names their states.
