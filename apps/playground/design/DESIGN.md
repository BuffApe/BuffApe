# Playground design system

The look and the words of the playground, BuffCore's reference product. `theme.ts` is the token
source; this file is the contract the screens, the prototype and the build are held to.

## Direction

The playground is a clear, calm product: content first, chrome second, one accent per screen. It is
the example every other product can copy, so it stays honest and unornamented. A screen that argues
for another direction is a design change, not a local choice.

**Notes, its app,** is the smallest honest version of that direction: one field to write in, one
list to read, and no chrome that does not help the next note. The note is the page. A list of seven
notes and one long one is the everyday state, not an edge case; the empty list is written as
carefully as the full one.

## Voice, tone and character

We sound like a competent colleague: plain, specific, warm without being chatty. Short sentences.
No hype, no exclamation marks. Say what happened and what to do next; use "you" for the reader and
"we" for the product. A button names its action; an error names the thing to fix.

- **Do:** "Saved. Your note is in the list." · "That address is already in use. Sign in?"
- **Do:** "Your note did not save. Your words are still here; try again."
- **Don't:** "Awesome! 🎉 Your note was successfully saved!" · "An error occurred."

## Visual theme and atmosphere

Calm, functional and quietly confident, in the precision look (made from BuffCore's Neutral starter
theme). Whitespace is the main
separator, the accent is rare, and light, dark and high contrast are equal citizens.

## Color roles

Only the semantic tokens: `surface-canvas`, `surface-page`, `surface-panel`, `surface-sunken`,
`text-strong`, `text-body`, `text-muted`, `border-hairline`, `border-control`, `brand-solid`,
`brand-on-solid`, `brand-ink`, `success-*`, `warn-*` and `danger-*`. One accent element per screen; a
raw value lives in `theme.ts`, never in a screen.

## Typography

Display, body and mono come from the theme. Type size and line height come from tokens; sentence
case for headings and labels. Mono is for commands, addresses, identifiers and printed output.

## Components

Every screen draws from `@buffcore/ui` or `@buffcore/admin-shell`. The playground's own components
live in `design/components/`, read only tokens, and each has a showcase scene with every state.
`NoteCard` is the kept note: a title, its words and the day, on the page's panel surface. No
one-off button, card, field or badge styles.

## Layout, spacing and density

Space comes from the tokens. Desktop content sits in the readable page width; phone layouts stack
and keep 44px touch targets. Start and end, never left and right. The first useful action is visible
without a scroll on a phone.

## Motion

Motion explains a change and stays short, using the theme's duration and easing tokens. Nothing
loops or bounces for decoration; reduced motion is respected.

## Depth and elevation

Two levels: flat by default, raised for menus and dialogs. Borders carry structure before shadows;
use the shadow tokens. No glassmorphism or decorative gradients.

## Do's and don'ts

- **Do** let whitespace work; one accent, one primary action; name the next step.
- **Do** show the empty, loading, error and offline states, not only the happy one.
- **Don't** invent a color, font, size or radius outside the theme.
- **Don't** hide a failure behind "Something went wrong"; name it.
- **Don't** solve a layout problem with a second visual style.

## Agent guide

Read this file before changing a screen or a component. Use the tokens; run `pnpm ape design check`
before the snapshot, and `pnpm ape prototype snapshot` for every scene. When a look changes, run
`ape-critique` after the snapshot and answer its Fix list. A new component is its own change, with
its showcase, before a screen uses it.
