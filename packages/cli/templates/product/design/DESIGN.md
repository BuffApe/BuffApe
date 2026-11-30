# {{name}} design system

The look and the words of {{name}}. `theme.ts` is the token source; this file is the contract the
screens, the prototype and the build are held to. `manifest.json` names the package.

## Direction

{{name}} is a clear, calm product: content first, chrome second, one accent per screen. It should
feel like a well-made tool a person can use without being taught — quiet, quick, and obvious about
what to do next. Every screen argues for this one direction; a screen that argues for another is a
design change, not a local choice.

## Voice, tone and character

We sound like a competent colleague: plain, specific, warm without being chatty. Short sentences.
No hype, no exclamation marks, no jokes at the reader's expense. Say what happened and what to do
next. Use "you" for the reader and "we" for the product. A button names its action; an error names
the thing to fix.

- **Do:** "Saved. Your note is in the list." · "That address is already in use. Sign in?"
- **Don't:** "Awesome! 🎉 Your note was successfully saved!" · "An error occurred."

## Visual theme and atmosphere

Calm, functional and quietly confident, starting from BuffCore's Neutral theme. Whitespace is the
main separator, the accent is rare, and the page never looks busier than its content. Light and dark
are equal citizens; high contrast is a first-class mode, not a filter.

## Color roles

Draw color only from the semantic tokens: `surface-canvas`, `surface-page`, `surface-panel`,
`surface-sunken`, `text-strong`, `text-body`, `text-muted`, `border-hairline`, `border-control`,
`brand-solid`, `brand-on-solid`, `brand-ink`, `success-*`, `warn-*` and `danger-*`. One accent
element per screen. A raw hex value belongs in `theme.ts`, never in a screen or a component.

## Typography

Display, body and mono come from the theme's fonts. Use the type tokens for size and line height;
sentence case for headings and labels, title case only for names. The mono face is for commands,
addresses, identifiers and printed output, never for prose. Paragraphs stay under about 70
characters per line where the layout allows.

## Components

Every screen draws from `@buffcore/ui` or `@buffcore/admin-shell`. A component the product needs and
BuffCore lacks lives in `design/components/`, reads only tokens, and has a showcase scene showing
every state. No one-off styles for a button, card, field or badge; changing a component changes
every screen that uses it, and that is the point.

## Layout, spacing and density

Use the space tokens, not ad-hoc numbers. Desktop content sits in the page's readable width; phone
layouts stack and keep a 44px touch target. Start and end, never left and right. Density follows
the content: a list may be compact, a form never is. The first useful action is visible without a
scroll on a phone.

## Motion

Motion explains a change: a panel opens, a row leaves, a result arrives. Use the theme's duration
and easing tokens; keep it short. Nothing loops, nothing bounces for decoration, and reduced motion
is respected by the shells.

## Depth and elevation

Two levels: flat by default, raised for menus, dialogs and anything that floats above the page. Use
the theme's shadow tokens; borders carry structure before shadows do. No glassmorphism, no
decorative gradients.

## Do's and don'ts

- **Do** let whitespace do the work; one accent, one primary action; write the next step.
- **Do** show the empty, loading, error and offline states, not only the happy one.
- **Don't** invent a color, font, size or radius outside the theme.
- **Don't** hide a failure behind a generic "Something went wrong"; name it and what to do.
- **Don't** add a second visual style to solve a layout problem; change the layout.

## Agent guide

Read this file before changing a screen or a component. Use the tokens; run `pnpm ape design check`
before the snapshot, and `pnpm ape prototype snapshot` for every scene. When a look changes, run
`ape-critique` after the snapshot and answer its Fix list. A new component is its own change. If the
design system cannot express a need, add the component here first, with its showcase, then use it.
