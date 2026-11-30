# Clear and calm

> Use when the product is a tool, a dashboard or a utility: the work matters more than the wrapper.
> This is the template's default direction.

## Direction

Content first, chrome second, one accent per screen. Quiet, quick and obvious about the next step.
If a screen needs a second visual idea to explain itself, the layout is wrong.

## Voice, tone and character

A competent colleague: plain, specific, warm without being chatty. Short sentences, no hype, no
exclamation marks. Say what happened and what to do next. "Saved. Your note is in the list." Never
"Awesome! Your note was successfully saved!"

## Visual theme and atmosphere

Off-white canvas, white panels, near-black ink, one cobalt accent. Whitespace separates; borders
carry structure; light, dark and high contrast are equal.

## Color roles

Start from the Neutral theme. Canvas `#f7f7f5`, panel `#ffffff`, ink `#171717`, muted `#6b6b6b`,
border `#e4e4e1`, accent `#2f6feb` under a white label. One accent element per screen; raw values
live in `theme.ts`.

## Typography

Inter (or the system sans) for display and body; JetBrains Mono or the system mono for commands,
addresses and identifiers. 15–16px body, 1.5 line height; sentence case. No more than three sizes on
one screen.

## Components

BuffCore's components only, plus the product's own in `design/components/`, each with its showcase.
Buttons are 8px radius with a clear label; cards are flat with a hairline; fields are quiet until
focused.

## Layout, spacing and density

A 12-column desktop grid with a readable page width; phone layouts stack with 44px targets. Space
comes from tokens (4, 8, 12, 16, 24, 32, 48). The first useful action is visible on a phone without
a scroll.

## Motion

Short and explanatory: 120–180ms, ease-out, opacity and a small translate. Nothing loops.

## Depth and elevation

Flat by default; raised for menus and dialogs only. A hairline before a shadow.

## Do's and don'ts

- **Do** subtract before adding; one primary action; name the next step.
- **Do** show empty, loading, error and offline states.
- **Don't** use gradients, glass or more than one accent per screen.
- **Don't** send a generic "Something went wrong"; name the failure.

## Agent guide

Use the tokens; run `ape design check`; take the full snapshot when the look is done; `ape-critique` after a look change.
A new component is its own change, with its showcase, before a screen uses it.
