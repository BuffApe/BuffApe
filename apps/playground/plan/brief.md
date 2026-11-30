# Brief: Notes

The playground's app, and BuffCore's reference product: the small, real product every other
document points at. This file is the sentence every later decision is tested against
(PROCESS.md, stage 1). The prototype is in `prototype/`; its scenes are the snapshots.

## The idea

Notes is a quiet place to write something down before it is forgotten. One field, one button, and
a list that keeps each note with the title and day it was written. AI suggests a title, so the
person never has to name a note; it stays a suggestion, and a plain title is always there when AI
is off or the network is.

It is not a notebook app with folders, tags, sharing or a second brain. The product is the loop:
write, save, find it again.

## Who it is for

- **A member** with a phone or a browser, in a quiet moment: they have one thought and thirty
  seconds. They will not learn a system, accept a slow screen or lose a draft. They write in
  English or Spanish and may need larger text.
- **A person returning** to a list of notes written over weeks, some of them long.
- **A support operator** in the playground's console, who answers "where did my note go?" and
  needs to see a customer's notes without asking for a password.

The people who are **not** the audience: teams who want to share notes, writers who want a rich
editor, anyone who needs attachments, folders or search across years.

## The jobs

1. When I have a thought, write it down and keep it before I lose it.
2. Let the note title itself, so I don't stop to name it.
3. Find what I wrote before, newest first, with its words and the day.
4. Write when the network is bad without losing a word; try again when it is back.
5. Sign in on a new phone and see the notes I already have.
6. Read the list when the text is too small for me.
7. Change the language and have the whole app follow, including the next time.

## The shape

- **The app** (`apps/app`, Expo: web, iOS, Android): the Notes screen, the first-note welcome
  after sign-up, Settings, and sign-in. A member, signed in; a profile on a shared device writes
  without AI.
- **The console** (`apps/admin`): Support › Notes, every account's notes, audited, with the
  account they belong to. It is the shell's approved screen, not part of this prototype's app.
- **The API** (`apps/api`): the `notes` module's `createNote` and `listNotes`; the AI title is a
  purpose (`suggest-title`) with its fixture in development.
- **Roles:** members write and read their account's notes; an operator with the audit right reads
  them in the console. No sharing between accounts.

## The constraints

- The playground turns on every BuffCore feature: profiles, consent, push, in-app notifications,
  uploads, automation, analytics, API keys, MCP, the AI gateway. Notes uses only what it needs.
- **The prototype is one app on a store** (PROTOTYPE.md): the screens are the real views; the
  store's types are the data model. No screen is built before it is approved in the prototype.
- **AI through the `ai` module**, by purpose, never a provider call. In development its fixture is
  the answer; no live model runs in a test or a snapshot.
- **Every word through `t()`**, every date through `Intl`; English and Spanish, light, dark and
  high contrast. Large text (up to 130%) must not cut a note off.
- **Synthetic data only.** The notes, the person and the times are made up.
- The prototype is development-only: `/prototype` on the web app and the scenes are dropped from
  a production build.

## What good looks like

- A new member writes their first note and sees it saved in under a minute, without reading
  anything.
- A save that fails says so plainly, keeps every word, and succeeds on the next try.
- A long note reads at 390 and 1440, at 100% and 130%, in English and Spanish, in light and dark.
- The list is believable: empty, one, seven, a long one, loading, failed and offline.
- A person reviewing the prototype plays all seven journeys and switches every state without a
  dead end, a gallery or a second design system.

## Not this time

- **Editing or deleting a note.** The loop is write and keep; a change starts a new prototype.
- **Search, tags, folders, attachments, sharing, a rich editor.** One field, one list.
- **The bell and the account screens in the app's prototype.** They are the shell's approved
  screens; the brief's jobs do not need them. The real app still passes them in member mode.
- **The console's Notes screen in the app's prototype.** It is a scene of its own (`admin-notes`).
- **Notifications, push, payments, the waitlist.** The playground has them on; Notes does not use
  them in this loop.
- **A second design system, theme or component set.** Notes uses the playground's design system.
- **The workbench's own J3-J7 and J9 journeys and BuffApe.** Their own milestones.

## Open questions

- **Should a note open on its own screen?** Today a note is a card in the list, and the long note
  is the case to watch. A detail screen is the first candidate after this loop.
- **Should the AI title be accepted before saving?** The prototype streams it into the page and
  saves with it; a person can type a note and save without asking. If a person wants to edit the
  suggested title, that is the same missing detail screen.
- **How long is a note?** The long sample is a few paragraphs. No limit is enforced in the
  prototype; the built module's limit is a product decision.
- **What does "Later" do after sign-up?** The prototype goes to the empty Notes screen; a real
  product might show the welcome again.
