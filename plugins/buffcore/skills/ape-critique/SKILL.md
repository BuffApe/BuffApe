---
name: ape-critique
description: "Review a working prototype on seven dimensions, scoring Look from the snapshots before reading the design contract. Write design/critique.md with evidence, Keep / Fix / Quick wins and P0/P1 priorities. Run by a fresh agent, after a passing full prototype snapshot and before a version is recorded."
---

# The critique

A design review with a spine. The automatic checks say what is objectively wrong (contrast, cut-off
text, raw values, missing states); `ape-critique` says what a person will feel and where the app is
weak. It is judgment, not a replacement for the checks, and it never approves anything.

Run it when:

- a working prototype is ready for review (PROCESS.md, stage 4), after the full `ape prototype snapshot`
  passes and before `ape prototype version` records a version;
- a look changes (stage 3), after `ape design check` and the snapshot;
- a person asks for a design review.

Run it as a fresh agent, never the one that drew the looks and never in the same turn that built
them: a new studio turn or a new session, which reads the repository and the snapshot, not the
drawing agent's account of them. The agent that drew the scenes never runs this skill in its own
turn, even when asked to finish the prototype: it ends its turn after the passing full snapshot and
says the critique comes next, as a turn of its own.

## Read before you score

1. **Look first.** Open the desktop and 390 px screenshots from the passing snapshot (desktop scenes
   at the product's frame, `prototype.frame` in `buffcore.config.ts`, 1440 by 900 by default). View them
   beside the reference images and approved comp the person supplied. The approved comp comes
   first: `prototype/versions/comp.json` names its folder (`prototype/snapshots/comp/<commit>/`); score Look
   against it before anything else, at the first surface's width (`Surface:` in
   `plan/structure.md`, desktop when absent). Look for the references in
   `design/references.md` (the reference study and its pictures' paths), then in `design/` and
   `plan/`, including links in `plan/changes/`. Read only what locates the images. If
   there are no references, write "no references on file" and name the best examples you know in
   the same field to score against. Include the approved comp in the comparison whenever available.
2. Write two or three plain sentences about what you see: rhythm, density, contrast and whether the
   screens feel like one app. Record the **Look** score now, before opening `design/DESIGN.md` or
   reading any contract text, including the written directions in `ape-design-system`.
3. Then read only what the change touches, by heading: list the headings of the brief
   (`plan/brief.md`), the core and alternate paths (`plan/journeys.md`) and the design contract
   (`design/DESIGN.md`) with `grep -n '^## '`, then read the sections the change's screens and
   journeys touch, plus DESIGN.md's Direction, Voice, Color roles, Typography and Layout, spacing
   and density. Never read these files whole.
4. Review the working prototype, its store and seeds, the snapshot report, `ape design check` and
   `ape prototype data`. Use journey tests or the panel replay to see each path run.
   Use the design check's advisory hints on repeated UI patterns, narrow layouts and unloaded theme fonts to locate details to review.
   Read the snapshot's layout hints first (`hints` in `report.json`, the lines that start "Layout
   hint"): overlaps, edges a few pixels off their siblings', a sibling's odd padding or gaps, and
   space off the spacing scale. The Detail and craft pass below confirms or dismisses each one.
5. Read the change's "What the person using it will ask" section and the questions pass's answers
   (`ape-prototype`). Find the element named for each question on each screen the change adds or changes.
6. Score the remaining six dimensions using that evidence.

## The seven dimensions

Score each dimension independently from 0 to 10.

### 1 · Look · 0–10

Does it look at home in its field and have a look of its own? Does one thing lead on each screen?
Do the type pairing and scale set the order? Is the surface quiet, with chips, borders and icons
used only where they help? Does each layout feel designed for its width at 1440 px and 390 px?

- 0–4: generic or crowded. 5–6: fits the field, with weak focus or an awkward width. 7–8: cohesive
  and clear at both widths, with a few misses. 9–10: distinctive, quiet and deliberate at both widths.

### 2 · Direction and voice · 0–10

Does the app argue for one direction — the one in `DESIGN.md` — through its layout, color, type and
words? Does it sound like the product's voice on every screen, including errors, empty states and
payments? A second style, a joke in the wrong place, or a generic "Something went wrong" is evidence.

- 0–4: several products in a trench coat. 5–6: one direction, drifting in the edges. 7–8: coherent,
  a few misses. 9–10: every element and every sentence belongs.

### 3 · Hierarchy and clarity · 0–10

Can a stranger tell what to read first, second and third — and what to do next — without being
taught? Does the primary action win? Are labels literal, and is the empty state as considered as the
full one? A row, card or list item that needs more than about two lines at 390 px costs points.
For a long label, long value or wrapped title, name the screen and say what to shorten or restructure.

- 0–4: everything shouts. 5–6: the hero works, the body does not. 7–8: clear tiers, an occasional
  collision. 9–10: the eye moves with no friction.

### 4 · Detail and craft · 0–10

The 90/10: alignment, leading, numbers on their baseline, 44px targets, the cut-off at 390, the
focus ring, the long name, the date in the reader's language. Cite the element and, where you can,
the screenshot or the line.

**The spacing and layout pass.** Look at each screenshot at 1440 and at 390 for these, in order:

- **Padding inside** cards, rows, sheets and controls: the same component has the same padding
  everywhere, and text never sits closer to an edge than to its neighbours.
- **Gaps between sections:** a larger gap between groups than inside one, the same step for the
  same relationship on every screen, and nothing floating halfway.
- **Shared edges and the grid:** titles, fields, cards and lists start on the same edge; a box a
  few pixels off its siblings is a slip; columns line up across rows.
- **Siblings that should match:** cards in a list, buttons in a row and items in a menu share size,
  padding and alignment, unless one is meant to lead.
- **Crowding and emptiness:** at 390, nothing touches, wraps awkwardly or loses its padding; at
  1440, the content is not lost in empty space or stretched past a readable width.

Each finding names the screenshot, the element and the spacing token that should apply (the
theme's `space-*` steps, `design/DESIGN.md`'s layout rules). Then go through the snapshot's layout
hints: confirm each one you see in the screenshot as a finding, or dismiss it with the reason (meant,
or not visible). A meant one the scene should mark with `layoutExceptions` in
`prototype/scenes.ts`, with the reason; say so under Fix as a P1.

- 0–4: visible tape and string. 5–6: most screens clean, a few ragged. 7–8: polished, an expert finds
  two or three misses. 9–10: nothing to apologise for.

### 5 · Journeys and functionality · 0–10

Does every core journey from `plan/journeys.md` run, from its base state to its end state, including
the branches that matter?
Does the data feel real (empty, one, many, long, error, offline, slow)? Is there a dead end, a state
with no way back, an action that does nothing, a success that never confirms, a failure that hides
its cause? Can the person take over from a journey and keep going?

Open the product's invariants test file (the template puts it at
`prototype/invariants.test.ts`). In this dimension of the report, list each flow and
the invariant it could break without a test or a step exercising that case. If the file is
missing, record the gap.

- 0–4: the screens look fine; the journeys do not run. 5–6: the happy path works, branches are
  missing. 7–8: the core paths and the important branches work; one or two rough edges. 9–10:
  defensively complete — every journey and every meaningful failure has a way forward.

### 6 · Innovation and character · 0–10

Does one moment make a person lean in — a layout, a transition, a turn of phrase that is unmistakably
this product? Is it earned by the direction, or grafted on? Appropriate conservatism is allowed to
score 5; do not punish a tool for being a tool.

- 0–4: generic AI median. 5–6: competent and unmemorable. 7–8: one memorable move, the rest solid.
  9–10: several moves worth stealing, each serving the thesis.

### 7 · How it works is visible · 0–10

Built on the questions pass (`ape-prototype`): for each screen the change adds or changes, is the
element the answer names really there, and does it really answer? The four questions: who enters or
is reached, and can they be seen by name; from what data, and how it is kept up to date; what it
costs; what each control does. A control whose result a person cannot tell before pressing it, a
count with no names behind it, a list of bare titles, an action that reaches people the screen never
shows: each is evidence. "Does not apply" with a reason is fine; without one it is a miss. Simple is
for the person using the screen, not the thinnest screen.

- 0–4: the screens look fine; nobody can tell what they do or who they touch. 5–6: some answers are
  there, others assumed. 7–8: every question answered on the screen, one or two thinly. 9–10: a
  stranger could say how it works from the screen alone.

## Scoring discipline

- **Evidence per score.** Name the screen, the element, the journey step, the screenshot. "Feels
  off" is not a score.
- **Use the worst sustained band.** One polished screen cannot lift the score for a recurring flaw.
- **Keep the seven scores independent.** 7 means strong. A score of 8 or above needs clear evidence.
  Report the sum out of 70. Recheck the evidence if the total is above 56. Each P0 still needs
  fixing before the version can be recorded.
- **Functionality can be low while the look is high.** Say so plainly.
- **Compare with the checks, not instead of them.** The snapshot already covers contrast, cut-off
  text and touch targets; cite its report where relevant.

## The report

Write `design/critique.md` as the current review only: replace the whole file, never append to it.
Older reviews stay in git history. A recheck of the P0s edits that same report (it strikes the fixed
ones through) instead of adding a new one. In a fresh studio turn, which is
read-only, do not write the file: reply with the whole report below and nothing else, and the studio
writes `design/critique.md` from your reply, replacing the file the same way (a reply without this
shape is not recorded).

```markdown
# Critique · <product> · <commit>

Reviewed <what> on <date>. Verdict: <one line>.

## Scores
| Dimension | Score | Band |
|---|---|---|
| Look | 7 | Strong |
| Direction and voice | 8 | Strong |
| Hierarchy and clarity | 7 | Strong |
| Detail and craft | 6 | Functional |
| Journeys and functionality | 5 | Functional |
| Innovation and character | 6 | Functional |
| How it works is visible | 6 | Functional |

Total · 45/70

## Look · 7/10
<two or three sentences written before reading the contract, citing both widths. Name the
references or write "no references on file" and name the examples. Name the approved comp if used.>

## Direction and voice · 8/10
<evidence, 30–80 words, naming screens and elements>

## Hierarchy and clarity · 7/10
…

## Detail and craft · 6/10
<evidence; then the spacing and layout pass: each finding with its screenshot, element and token,
and each layout hint of the snapshot confirmed or dismissed with the reason>

## Journeys and functionality · 5/10
…

## Innovation and character · 6/10
…

## How it works is visible · 6/10
<for each screen, the four questions: the element that answers each, or what is missing>

## Keep
- <3–5 concrete things not to break, cited>

## Fix
- **P0** <must-do, the most expensive visually or in a journey>
- **P1** <should-do>

## Quick wins
- <3–5 changes of 5–15 minutes with disproportionate impact>
```

One sentence in chat before writing the file ("The review of X across seven dimensions is in
`design/critique.md`."), then the file. Do not paraphrase the whole report in chat. In a fresh studio
turn the reply is the report itself, with no sentence before it.

## After the critique

1. The agent fixes the P0s and P1s; a change of look goes back through `ape-design-system`, the
   design check and the snapshot. A change of journey goes back through `plan/journeys.md` and the
   prototype.
2. Rerun the critique only when the person asks, or when the fixes changed the look or a journey.
3. The prototype's version is recorded only after the P0s are fixed (the fixes are another snapshot
   and another review). A person approves the commit. The critique is advice, never approval.
   `ape prototype version` refuses while `design/critique.md` marks an open P0, naming it: any line
   that starts with P0 (the Fix list's `- **P0**`) or marks one (`[P0]`, `| P0 |`), as the Autopilot
   approver reads it. Write P0 nowhere else. Once one is fixed, strike it through and say how:
   `- ~~**P0** <what>~~ <how it was fixed>`. Commit the critique, then take the snapshot again: the
   version reads the critique in the commit it records. With no critique on file the version is
   recorded and the command says so.
4. Update `design/critique.md` in place: one report, the current one; git keeps the older ones.

## Hard rules

- **Seven scores, every time.** Record Look before reading the contract.
- **Evidence, not adjectives.** If you cannot cite it, do not score it.
- **A fresh agent.** Not the one that drew the looks, and not in the turn that built them.
- **No fixes in the review.** The critique reports; the changes are their own edits, checked again.
- **Never replace the checks.** `ape design check`, the snapshot, the journeys' tests and the data
  model are the objective gates; the critique is the human judgment on top.
- **Local only.** The review reads the repository; no cloud is needed.
