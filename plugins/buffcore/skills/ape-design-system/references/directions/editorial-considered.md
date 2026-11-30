# Editorial and considered

> Use when the product is about writing, reading or taste: a publication, a portfolio, a premium
> service. The product should feel edited, not assembled.

## Direction

A page with a point of view: strong typography, a measured grid, one image or number that carries
the screen. Calm but not neutral; the restraint is the style. Every element earns its place.

## Voice, tone and character

A good editor: measured, curious, precise. Longer sentences are allowed when they are clear. No
jargon, no hype, no exclamation marks. "The first issue arrives on Thursday. You can change the
address until then." Never "Get ready for an amazing journey!"

## Visual theme and atmosphere

Warm paper `#f6f1e7`, ink `#1c1a17`, a deep accent `#274c3c` or burgundy `#6b2433`, hairlines
`#d9cfbf`. Serif display, sans body, generous margins, rules instead of cards. Light mode is the
primary; dark mode is a considered inversion, not a filter.

## Color roles

Semantic tokens. The accent is deep and rare: links, one rule, one mark. Success, warning and danger
stay conventional but muted.

## Typography

A serif display (Newsreader, Source Serif 4 or Georgia) for headings and long-form; a humanist sans
for UI and body (Source Sans 3 or the system sans). 17–18px body, 1.6 line height, a measured
65–75 character line. Small caps or letterspaced labels for metadata only.

## Components

BuffCore's components with quiet borders and 2–4px radii. Cards are rare; a rule and whitespace do
the work. Forms are plain and legible. The product's own components live in `design/components/`,
each with a showcase.

## Layout, spacing and density

A 12-column grid with a narrow reading column; asymmetric image or number placements; 8, 12, 16, 24,
32, 48, 64 spacing. White space is structure. On phones, the reading column is the screen.

## Motion

Slow and sparse: 240–320ms, fade and a short rise. Page changes can feel like a turn. No bounce.

## Depth and elevation

Almost flat; a raised level only for a menu or dialog, with a soft shadow. Borders and rules carry
structure.

## Do's and don'ts

- **Do** set a reading measure and keep it; one strong image or number per screen.
- **Do** use rules, margins and type contrast instead of boxes.
- **Don't** use a second display face or a bright accent.
- **Don't** center long body text or set it in all caps.

## Agent guide

Start from Neutral, replace the fonts and the brand ramp, keep the contrast checks. Run
`ape design check`; take the full snapshot when the look is done, in every language; `ape-critique` after a look change.
