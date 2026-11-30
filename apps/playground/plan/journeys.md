# Journeys: Notes

The paths a person actually takes, written before the prototype (PROCESS.md, stage 2). Each
journey here has a base state, steps, the branches that change what the person decides, and an end
state; `prototype/journeys.ts` mirrors them so the panel plays them and the tests replay them.

## The people and their states

| Person | They arrive | What changes |
|---|---|---|
| A new member | just after sign-up, no notes | the first-note welcome, then the empty list |
| A returning member | one note, or seven | write and keep the next one; read the long one |
| A member offline | a draft and a failed save | retry when the network comes back |
| A member on a new phone | signed out | sign in and see the notes again |
| A member who needs larger text | the list | read it at 130%, then back |
| A member in Spanish | Settings in English | choose Spanish; the app follows |
| A support operator | the console's Notes screen | every account's notes, audited (a scene, not this app's loop) |

## Core paths

Each row is a journey. The happy route is the row; a branch that changes what the person decides
is in its own column or the row below.

| # | Journey | Actor | Base state | Steps | Branches and failures | End state |
|---|---|---|---|---|---|---|
| J1 | **Write the first note** | new member | `first-run` | welcome → the empty list → type → ask AI for a title → save | save fails (J4's state) | saved, one note |
| J2 | **Keep a note** | returning member | `one` | the list → type → the AI title arrives → save | AI off (`suggestion-off`); save fails (J4) | saved, two notes |
| J3 | **Read with bigger text** | member who needs it | `long` | the long note → 130% → back to 100% | the long note wraps, never cuts off | read |
| J4 | **When saving fails** | offline member | `offline` | the error → retry while offline → back online → retry | still offline (a second state) | saved |
| J5 | **The list didn't load** | returning member | `load-failed` | the error → retry → the notes arrive | the load fails again (retry stays available) | the list |
| J6 | **Sign in again** | member on a new phone | `signed-out` | sign in → a wrong password → the right one → the list | a forgotten password (the shell's reset, not this loop) | signed in |
| J7 | **Another language** | member in Settings | `settings` | Settings → Spanish → the notes in Spanish | sign out (goes to J6) | Spanish notes |

**What every journey must show:** the real screen, the real components, a result the store actually
produces, and a way forward from every failure. If a journey has a branch that changes what the
person decides, it is a named state below.

## The states

Every state is a seed of the store and the screen it opens on (`prototype/seeds.ts`).

| State | What it loads |
|---|---|
| `first-run` | signed in, no notes, the first-note welcome |
| `empty` | signed in, no notes, the day's tip |
| `one` | one kept note |
| `many` | seven notes, one of them long |
| `long` | the long note and one short one, for wrapping |
| `slow` | the list is still loading |
| `load-failed` | the list failed; Retry is offered |
| `save-failed` | a draft, and the server refused the save |
| `offline` | a draft, the network is down, and a retry while offline fails |
| `saved` | a note just saved, with its confirmation |
| `suggesting` | a draft, and the AI title is on its way |
| `suggestion-off` | a draft, AI off: a plain title is used |
| `signed-out` | the sign-in screen |
| `wrong-password` | the sign-in screen with a wrong password said plainly |
| `settings` | Settings: language, display, sign out |

The look is not a state: display (light, dark, high contrast), language (English, Spanish) and text
size (100%, 115%, 130%) are the review surface's choices, and a journey step may set them (J7).

## What the prototype must show

- The welcome after sign-up, the empty list, the first save, and the confirmation.
- Seven notes and the long one at 390 and 1440, 100% and 130%, in English and Spanish.
- A failed save with the words kept, an offline retry, and the recovery; a failed load with Retry.
- The sign-in screen, a wrong password, and the notes back after signing in.
- Settings changing the language and the whole screen following it.
- The actions that change something: Save adds the note; Retry saves or loads; Sign out leaves.

## The machine

`prototype/journeys.ts` mirrors this file: a base state, the actions and the screen for each step,
so the panel can play it and the tests can replay it. `prototype/store.ts` holds the actions;
`prototype/seeds.ts` the states. A journey that cannot be replayed is not a journey yet.
