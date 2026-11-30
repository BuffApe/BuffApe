// Notes' named starting states: each a seed of the store and the screen it opens on. The state a
// journey starts from is its base (plan/journeys.md); the panel lists all of them.

import { member } from './data/member.ts';
import { longNotes, manyNotes, notes, oneNote, savedNotes, tip } from './data/notes.ts';
import type { NotesPage, NotesScreen } from './store.ts';

/** The named states the panel offers (plan/journeys.md). */
export const NOTES_STATES = [
  'first-run',
  'empty',
  'one',
  'many',
  'long',
  'slow',
  'load-failed',
  'save-failed',
  'offline',
  'saved',
  'suggesting',
  'suggestion-off',
  'signed-out',
  'wrong-password',
  'settings',
] as const;
export type NotesState = (typeof NOTES_STATES)[number];

/** The screen each state opens on. */
export const START_SCREENS: Record<NotesState, NotesScreen> = {
  'first-run': 'first-note',
  empty: 'notes',
  one: 'notes',
  many: 'notes',
  long: 'notes',
  slow: 'notes',
  'load-failed': 'notes',
  'save-failed': 'notes',
  offline: 'notes',
  saved: 'notes',
  suggesting: 'notes',
  'suggestion-off': 'notes',
  'signed-out': 'sign-in',
  'wrong-password': 'sign-in',
  settings: 'settings',
};

/** The state the home opens on: the honest beginning, an empty list. */
export const START_STATE: NotesState = 'empty';

/** The sample's clock and person: made up, never a real account. */
export const SAMPLE = {
  now: '2026-10-26T09:30:00.000Z',
  name: 'Ana',
  email: member.email,
} as const;

/** The page the other states start from: signed in, the list loaded, nothing being saved. */
function base(): NotesPage {
  return {
    screen: 'notes',
    session: { signedIn: true, name: SAMPLE.name, email: SAMPLE.email },
    notes,
    draft: '',
    saving: false,
    saved: null,
    savedByAi: false,
    saveError: null,
    loading: false,
    loadError: false,
    tip,
    suggestion: 'idle',
    suggestedTitle: null,
    sequence: 0,
    now: SAMPLE.now,
    signIn: { email: SAMPLE.email, password: '', step: 'password', busy: false },
    limits: {},
  };
}

/** The page for one starting state. */
export function seedFor(state: NotesState): NotesPage {
  const page: NotesPage = { ...base(), screen: START_SCREENS[state] };
  switch (state) {
    case 'first-run':
      return { ...page, notes: [], draft: '' };
    case 'empty':
      return { ...page, notes: [], tip };
    case 'one':
      return { ...page, notes: oneNote };
    case 'many':
      return { ...page, notes: manyNotes };
    case 'long':
      return { ...page, notes: longNotes };
    case 'slow':
      // The list is still coming; the app's timer lands it, or says it failed.
      return { ...page, notes: [], loading: true };
    case 'load-failed':
      return { ...page, notes: [], loadError: true };
    case 'save-failed':
      return {
        ...page,
        notes: oneNote,
        draft: 'Pick up the bike from the repair shop',
        saveError: 'failed',
      };
    case 'offline':
      return {
        ...page,
        notes: oneNote,
        draft: 'Pick up the bike from the repair shop',
        saveError: 'offline',
        limits: { offline: true },
      };
    case 'saved':
      return {
        ...page,
        notes: savedNotes,
        saved: 'Groceries for Monday',
        savedByAi: true,
        sequence: 1,
      };
    case 'suggesting':
      return {
        ...page,
        notes: oneNote,
        draft: 'Rice, black beans, plantains and limes for Sunday',
        suggestion: 'busy',
      };
    case 'suggestion-off':
      return {
        ...page,
        notes: oneNote,
        draft: 'Rice, black beans, plantains and limes for Sunday',
        suggestion: 'off',
      };
    case 'signed-out':
      return {
        ...page,
        notes: [],
        session: { ...page.session, signedIn: false },
        signIn: { ...page.signIn, busy: false },
        limits: {},
      };
    case 'wrong-password':
      return {
        ...page,
        notes: [],
        session: { ...page.session, signedIn: false },
        signIn: {
          ...page.signIn,
          password: 'not-the-password',
          busy: false,
          error: 'wrong',
        },
      };
    case 'settings':
      return { ...page, notes: oneNote };
  }
}
