// The full-screen prototype's sample: the marks a person made on the console's Notes, what they
// said, and the change the agent planned from exactly that.
import type { FsSample } from '../admin/src/prototype/views.ts';

export const studioFs: FsSample = {
  marks: [
    {
      n: 1,
      kind: 'area',
      where: 'Support › Notes',
      device: 'desktop',
      note: 'Add a strip: notes written today, and how many wait for a title',
      at: { x: 3, y: 5, w: 94, h: 13 },
    },
    {
      n: 2,
      kind: 'select',
      where: 'NoteCard on Support › Notes',
      device: 'desktop',
      note: 'A long note: show two lines, with Read more',
      at: { x: 30, y: 33 },
    },
    {
      n: 3,
      kind: 'draw',
      where: 'Drawing on Support › Notes',
      device: 'desktop',
      note: 'Move the account here, bigger',
      at: { x: 80, y: 12, w: 12, h: 7 },
    },
  ],
  text: 'Support wants a count of today’s notes at a glance, and a way to read a long note without opening it.',
  plan: {
    id: 'C-011',
    title: 'Support wants a count of today’s notes at a glance, and a way to read a long…',
    steps: [
      'Add to Area on Support › Notes (Console, desktop): “Add a strip: notes written today, and how many wait for a title”',
      'Add to NoteCard on Support › Notes (Console, desktop): “A long note: show two lines, with Read more”',
      'Add to Drawing on Support › Notes (Console, desktop): “Move the account here, bigger”',
      'Add to the data model only if a step needs it, and say so',
      'Snapshot every screen it changes, on phone, tablet and desktop, as the change’s first version to compare',
    ],
    touches: ['Console · Support › Notes'],
  },
};
