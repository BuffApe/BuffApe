# Technical and precise

> Use when the product is for developers, operators or analysts: a console, a CLI companion, a
> monitoring tool. The reader values exactness over decoration.

## Direction

Dense, exact, fast. Information is the interface: numbers align, labels are literal, and every
screen answers "what is true now?" One signal accent, used for state, not decoration.

## Voice, tone and character

A senior engineer: terse, exact, never cold for its own sake. Name the command, the value, the
consequence. "Deploy refused: the server runs acme-api. Nothing changed." No marketing, no
exclamation marks, no apologies. Explain a failure in one sentence, then the next command.

## Visual theme and atmosphere

Near-black canvas `#0d0f12`, raised panels `#15181d`, ink `#e8eaed`, muted `#9aa1ab`, hairline
`#2a2f37`, signal `#5eead4` on `#062a26`. Light mode is a true light mode, not an inversion. Dense
but never cramped.

## Color roles

Semantic tokens; state colors are meaningful: success, warning, danger, info. The signal accent is
for focus, selection and live state. Never use red for emphasis.

## Typography

IBM Plex Sans or the system sans for prose; IBM Plex Mono or JetBrains Mono for commands, ids,
values and logs. 13–14px body, 1.45; tabular numbers; a 4px-based scale. Labels are literal and
short.

## Components

BuffCore's admin components, plus the product's own in `design/components/`. Tables are first-class:
alignment, sticky headers, copyable cells. Buttons are 4–6px radius; fields are compact; code blocks
keep their whitespace and scroll.

## Layout, spacing and density

A 12-column grid with a wide content area; 4, 8, 12, 16, 24 spacing. Density follows the job: a
table can be tight, a destructive confirmation never is. Keyboard focus is always visible.

## Motion

Almost none: 90–140ms for a state change, no decorative motion. A spinner is a last resort; prefer a
state label and a timestamp.

## Depth and elevation

Flat; a hairline separates. Menus and dialogs get one raised level. Shadows are rare.

## Do's and don'ts

- **Do** align numbers, show units, and date everything.
- **Do** put the command, the id and the output in mono.
- **Don't** use a marketing voice, a gradient or a playful empty state.
- **Don't** hide a raw error; show the sentence and the next step.

## Agent guide

Use the tokens and the admin components; run `ape design check`; take the full snapshot when the look is done, including the
long-output and failure states; `ape-critique` after a look change.
