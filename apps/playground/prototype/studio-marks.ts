// Marking the running prototype and the one Send (0.8.45, slice M), built on today's preview.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type { MarksSample } from './studio-marks-view.tsx';
import { simpleData } from './studio-simple-data.ts';

/** The person's notes are sample data, not copy: they travel in the scene's props. */
const sample: MarksSample = {
  part: 'Note title',
  notes: [
    'Put the suggested title in the box, ready to keep.',
    'The keyboard covers Save here. Keep it above the keys.',
    'Say "Saved" for a moment after Save.',
  ],
  more: '',
  queuedWords: 'And the list should keep the newest note first.',
};

type Simple = SceneInput<{ admin: Pick<typeof admin, 'StudioSimple'> }>;

const scene = (look: 'marking' | 'queued', phone: boolean, title: string): Simple => ({
  key: `studio-marks-${look}${phone ? '-phone' : ''}`,
  title: `Marks · ${title}${phone ? ' · phone' : ''}`,
  group: 'Studio, made simple',
  surface: 'admin' as const,
  view: 'StudioSimple' as const,
  ...(phone ? { frame: 'phone' as const } : {}),
  props: {
    look: 'journey' as const,
    marks: { look, sample },
    pane: phone && look === 'queued' ? ('agent' as const) : ('page' as const),
    device: phone ? ('phone' as const) : ('desktop' as const),
    data: simpleData,
  },
});

export const studioMarksScenes: Simple[] = [
  scene('marking', false, 'a comment, an area and a drawing, listed above the box'),
  scene('marking', true, 'a comment, an area and a drawing'),
  scene('queued', false, 'the agent is busy: one card waits for its turn to end'),
  scene('queued', true, 'the agent is busy: one card waits'),
];
