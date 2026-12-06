# The spacing and layout pass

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
