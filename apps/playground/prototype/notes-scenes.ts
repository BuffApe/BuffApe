// Notes' scenes: the app's own screen over the store's named states, plus the first-note welcome
// and a wrong password. The home at `/prototype` is the app; these are the snapshot's proof
// (PROTOTYPE.md). Composed into `prototype/scenes.ts`.
import type { SceneInput } from '@buffcore/config';
import type * as app from '../app/src/prototype/views.ts';
import { longNotes, manyNotes, notes, oneNote, savedNotes, tip } from './data/notes.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const notesView = {
  notes: [],
  loading: false,
  draft: '',
  onDraft: tap,
  onSave: tap,
  saving: false,
  onSettings: tap,
  suggestTitle: { state: 'idle', disabled: true, onPress: tap },
} as const;

export const notesScenes: SceneInput<{ app: typeof app }>[] = [
  {
    key: 'notes-empty',
    title: 'Notes · empty',
    surface: 'app',
    group: 'Notes',
    view: 'NotesView',
    props: { ...notesView, tip },
  },
  {
    key: 'notes',
    title: 'Notes · with notes',
    surface: 'app',
    group: 'Notes',
    view: 'NotesView',
    props: { ...notesView, notes },
  },
  {
    key: 'notes-scaled',
    title: 'Notes · scale 1.3',
    surface: 'app',
    group: 'Notes',
    scale: 1.3,
    view: 'NotesView',
    props: { ...notesView, notes },
  },
  {
    key: 'notes-tablet',
    title: 'Notes · tablet',
    surface: 'app',
    group: 'Notes',
    frame: 'tablet',
    view: 'NotesView',
    props: { ...notesView, notes, draft: 'Pick up the bike from the repair shop' },
  },
  {
    key: 'notes-desktop',
    title: 'Notes · desktop',
    surface: 'app',
    group: 'Notes',
    frame: 'desktop',
    view: 'NotesView',
    props: { ...notesView, notes },
  },
  // The states a journey can reach, each the app's own screen over its seeded store. `NotesScene`
  // is the same mapping the home uses; a scene shows one state with no timers.
  {
    key: 'notes-one',
    title: 'Notes · one note',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'one', notes: oneNote, tip },
  },
  {
    key: 'notes-many',
    title: 'Notes · seven notes',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'many', notes: manyNotes, tip },
  },
  {
    key: 'notes-long',
    title: 'Notes · a long note',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'long', notes: longNotes, tip },
  },
  {
    key: 'notes-long-scaled',
    title: 'Notes · a long note at 130%',
    surface: 'app',
    group: 'Notes',
    scale: 1.3,
    view: 'NotesScene',
    props: { state: 'long', notes: longNotes, tip },
  },
  {
    key: 'notes-loading',
    title: 'Notes · the list is still loading',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'slow', notes: [], tip },
  },
  {
    key: 'notes-load-failed',
    title: 'Notes · the list did not load',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'load-failed', notes: [], tip },
  },
  {
    key: 'notes-save-failed',
    title: 'Notes · saving failed',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: {
      state: 'save-failed',
      notes: oneNote,
      tip,
      draft: 'Pick up the bike from the repair shop',
    },
  },
  {
    key: 'notes-offline',
    title: 'Notes · offline',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: {
      state: 'offline',
      notes: oneNote,
      tip,
      draft: 'Pick up the bike from the repair shop',
    },
  },
  {
    key: 'notes-saved',
    title: 'Notes · saved',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'saved', notes: savedNotes, tip },
  },
  {
    key: 'notes-suggesting',
    title: 'Notes · asking for a title',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: {
      state: 'suggesting',
      notes: oneNote,
      tip,
      draft: 'Rice, black beans, plantains and limes for Sunday',
    },
  },
  {
    key: 'notes-suggestion-off',
    title: 'Notes · AI title off',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: {
      state: 'suggestion-off',
      notes: oneNote,
      tip,
      draft: 'Rice, black beans, plantains and limes for Sunday',
    },
  },
  {
    key: 'first-note',
    title: 'First note · the welcome after sign-up',
    surface: 'app',
    group: 'Notes',
    view: 'FirstNoteView',
    props: { name: 'Ana', onWrite: tap, onLater: tap },
  },
  {
    key: 'notes-wrong-password',
    title: 'Sign-in · wrong password',
    surface: 'app',
    group: 'Notes',
    view: 'NotesScene',
    props: { state: 'wrong-password' },
  },
];
