# Warm and human

> Use when the product is for people, not operators: a community, a booking, a learning tool, a
> service a person returns to. The product should feel like a thoughtful host.

## Direction

Generous space, soft surfaces, a human hand. The interface should lower the shoulders: clear, kind,
never clinical. One warm accent, used where a person should act.

## Voice, tone and character

A thoughtful host: plain, kind, never saccharine. Contractions are welcome. Use "you"; say "let's"
only when the product is doing the work with them. A failure is a moment to help, not to blame:
"That code has expired. Send a new one?" Never "Invalid input."

## Visual theme and atmosphere

Warm paper `#faf6f0`, sand panels `#fffdf9`, ink `#241f1b`, muted `#756b62`, hairline `#e8ddd0`,
terracotta accent `#c2552f` under cream. Soft 12px radii; a little grain or texture only if it
survives dark mode and contrast.

## Color roles

Semantic tokens only. The nine brand tokens take the terracotta ramp; success stays green and
distinct, danger a deep red. Warmth comes from the canvas and type, not from tinting every panel.

## Typography

A humanist sans for body (Source Sans 3 or the system sans) and a warm serif for display (Fraunces or
Georgia) at large sizes only. 16–17px body, 1.55 line height; generous headings; no all-caps except
tiny labels.

## Components

BuffCore's components with the theme's radii. Buttons are pill or 12px, never sharp; cards have a
little air; fields have a visible label and a kind helper. The product's own components live in
`design/components/`, each with a showcase.

## Layout, spacing and density

A single readable column on phones, a calm 8-column grid on desktop. Space from tokens, biased
larger: 8, 12, 16, 24, 32, 48, 64. Let content breathe; avoid dense tables unless the job needs one.

## Motion

Gentle and brief: 160–240ms, ease-out. A sheet rises; a confirmation settles. No bounce, no confetti
unless the moment truly earns it.

## Depth and elevation

Soft elevation on floating sheets and cards; a warm shadow, never a hard black one. Borders are warm
and low-contrast.

## Do's and don'ts

- **Do** write like a person; name the feeling and the next step.
- **Do** use warmth in the canvas, type and spacing, not in a dozen accent colors.
- **Don't** be cute in an error, a payment or a privacy screen.
- **Don't** use a serif for body copy or a second accent.

## Agent guide

Start from Neutral and replace the brand ramp; keep success and danger distinct. Run
`ape design check`; take the full snapshot when the look is done; `ape-critique` after a look change.
