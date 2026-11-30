# Critique · Assistant (AO4 and AO5, drawn) · 2026-11-03

Reviewed the eleven `assistant-*` scenes at 1440 and 390, light and dark, from the snapshot's
screenshots and the views' code. This is a drawing for the owner's look, not a working page: the
scenes show the founder's example (the wholesale intake form, the people who said "weekly") at each
stage. A first pass found the points below; the fix pass changed them and the snapshot was taken
again (0 problems). The review ran on the same agent's drawing, so the owner's own look comes first.

## Scores

| Dimension | Score | Band |
|---|---|---|
| Direction and voice | 8 | Strong |
| Hierarchy and clarity | 7 | Strong |
| Detail and craft | 7 | Strong |
| Journeys and functionality | 8 | Strong |
| Innovation and character | 6 | Functional |

## Direction and voice · 8/10

A new page in the console's own look: Page, Panel, Banner, Chip, Badge, Sheet and the action bar,
semantic tokens only. The voice is plain and says what is true: "It sees contact details and ordinary
form answers. It keeps out health answers and children's data." "Nothing after the failed step ran."
The refused step says why in one sentence ("This is a health answer… I kept it out and did not read
it") instead of a code. Consent is stated as a person's ("I can't change anyone's choice").

## Hierarchy and clarity · 7/10

Question, then what it looked at (folded once it has answered), the answer, the ways to reach people,
the plan, the one primary button (Approve the plan, in the action bar). Each step reads in the same
order: what it does, then who, cost and when as chips. Fix pass: the first drawing kept the reads open
and pushed the answer below the fold; they now fold after the asking stage. The done scene put the
audit under the plan, out of view; it now comes first. Left: a four-step plan needs a scroll at 900 px.

## Detail and craft · 7/10

Zero costs no longer show "AI $0.00"; a free step says "No charge". The action key sits beside the
step's name instead of on its own line (a row shrank by a line). A refused step drops its cost and
time chips, which meant nothing. Publishing says "Your site" instead of "Reaches no one". Numbers,
dates and money go through `Intl`; strings pass `en-XA`; nothing is cut off at 390. At 390 the action
bar stacks the primary button under the status and takes about a fifth of the screen.

## Journeys and functionality · 8/10

Eleven scenes and one flow cover: first visit, asking, answer with consent counts, plan, editing a
step, a refused step, running, stopped, an always-human step waiting inside an approved plan, done
with the audit, and the phone. Approve is one action for the whole plan; edit and remove vanish once
approved; a failure offers one next step ("Run again from step 2"); the waiting step links to
Approvals. Missing: the question asked before approving (the other consoles' ConfirmDialog), shown in
no scene; the "stopped after some people were emailed" case; discarding an approved plan.

## Innovation and character · 6/10

The page earns trust by showing its reads and its limits, not by being clever. The consent meters and
the data-class sentence are its character. It could show the draft campaign email itself in the plan
(only its subject is a field of step 2).

## Keep

- The folded "What I looked at" and the per-person consent list: details on demand.
- Totals in one sentence: steps, people (counted once), AI cost, sending cost.
- The always-human chip before approval and the banner while waiting.

## Fix

- P0: none open.
- P1 (fixed): answer below the fold; audit out of view when done; "$0.00" chips; "Reaches no one" on
  publishing; chips on a refused step.
- P1 (open, for the owner): add the confirm question before approving, if the owner wants it
  drawn.
- P2: show the draft email's text in step 1's detail; a "some were sent" failure; the plan's cost
  against the AI purpose's daily cap.
