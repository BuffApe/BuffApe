# Bold and playful

> Use when the product is for creators, consumers or a young audience: a social tool, a game, a
> marketplace with personality. The product should have a point of view.

## Direction

Big type, strong color, one unmistakable idea per screen. The product should be fun to look at
without being hard to use. Play lives in the type, the color and one moment of motion — not in the
labels of serious actions.

## Voice, tone and character

A creative partner: confident, witty, never silly at the wrong moment. Short, punchy sentences. One
joke at most per screen; never in a payment, privacy or error. "Nice. That's live." Never "Your
request has been processed successfully."

## Visual theme and atmosphere

Cream `#fff8e7` or near-black `#111014` as the canvas, a hot accent `#ff4d6d` or electric `#c6ff3d`,
ink `#17131c`, and one deep neutral. 16–20px radii, chunky display type, a little asymmetry. High
contrast is part of the identity, not a mode afterthought.

## Color roles

Semantic tokens; the accent is loud and used once per screen. Success, warning and danger remain
recognizable and separate from the brand. Do not make every surface a different color.

## Typography

A characterful display (Bricolage Grotesque, Fraunces or a strong grotesque) for headlines, a clean
sans for body. Large headings, tight leading, sentence case. Mono only for data.

## Components

BuffCore's components with bolder radii and spacing. Buttons are chunky with a clear label; cards
can tilt or lift by one level, never more. The product's own components live in
`design/components/`, each with a showcase.

## Layout, spacing and density

Asymmetric but readable: a strong left edge, a large hero, one focal point. Space from tokens, with
one deliberate oversized gap. On phones, the first action is still visible.

## Motion

One memorable moment per journey: a card flips, a result pops, a progress bar celebrates. 200–320ms;
respect reduced motion; never block the next action.

## Depth and elevation

Flat with one raised level; hard, offset shadows can be part of the look if they stay readable in
dark mode. No glass.

## Do's and don'ts

- **Do** pick one bold idea and repeat it; keep serious actions plain.
- **Do** make the empty state a invitation, not a joke at the user's expense.
- **Don't** use three accent colors or a different radius on every component.
- **Don't** animate a destructive action.

## Agent guide

Start from Neutral and replace the brand ramp; keep success, warning and danger conventional. Run
`ape design check`; take the full snapshot when the look is done, including the reduced-motion state; `ape-critique` after a
look change.
