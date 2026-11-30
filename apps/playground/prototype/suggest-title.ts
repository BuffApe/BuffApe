// "Suggest a title" on Notes as scenes and a flow: the member types a note and the AI's title
// streams back; with AI switched off, a plain title says so. Added to the prototype in
// `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as app from '../app/src/prototype/views.ts';
import { notes, tip } from './data/notes.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const typed = 'Rice, black beans, plantains and limes for Sunday';
const page = {
  tip,
  notes,
  loading: false,
  draft: typed,
  onDraft: tap,
  onSave: tap,
  saving: false,
  onSettings: tap,
};
const suggest = { state: 'idle', onPress: tap } as const;

export const suggestTitleScenes: SceneInput<{ app: typeof app }>[] = [
  {
    key: 'notes-suggest-typed',
    title: 'Notes · suggest a title, the title streamed back',
    surface: 'app',
    group: 'Notes',
    view: 'NotesView',
    props: { ...page, suggestTitle: { ...suggest, title: 'Groceries for Sunday' } },
  },
  {
    key: 'notes-suggest-ai-off',
    title: 'Notes · suggest a title, AI switched off',
    surface: 'app',
    group: 'Notes',
    view: 'NotesView',
    props: {
      ...page,
      suggestTitle: { ...suggest, notice: 'ai_off', title: 'Note', disabled: true },
    },
  },
];

export const suggestTitleFlows: Flow[] = [
  {
    key: 'suggest-a-title',
    title: 'Type a note, get its title',
    steps: [
      { scene: 'notes', caption: 'Notes offers “Suggest a title” below the note.' },
      {
        scene: 'notes-suggest-typed',
        caption: 'The member types the note; the AI’s title streams back.',
      },
      {
        scene: 'notes-suggest-ai-off',
        caption: 'AI is switched off: a plain title, said plainly.',
      },
    ],
  },
];
