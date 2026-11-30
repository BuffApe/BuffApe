// Notes' one in-memory store: the page the screens read and a pure reducer over the actions they
// dispatch. The types are the data model (notes, the session, the draft and the list's state); the
// build replaces this with tables, routes and actions, and the views do not change. Prototype only:
// no network, no clock, no AI. The app's timers live in `notes-app.tsx`.
import type { NoteItem } from '../app/src/screens/NotesView.tsx';

/** The screens this product writes: its notes, the welcome after sign-up, settings, and the door. */
export const NOTES_SCREENS = ['notes', 'first-note', 'settings', 'sign-in'] as const;
export type NotesScreen = (typeof NOTES_SCREENS)[number];

/** Why a save or a load failed: the network, or the server. Said in words by the screen. */
export type SaveError = 'offline' | 'failed';

/** The sign-in form and what it is doing. */
export interface SignIn {
  email: string;
  password: string;
  step: 'password' | 'code';
  /** Waiting for an answer. */
  busy: boolean;
  /** A wrong email or password: the screen says so and keeps the form. */
  error?: 'wrong';
}

/** What the environment refuses, as a seeded state: the network, a failing save, a slow list. */
export interface NotesLimits {
  offline?: boolean;
  saveFails?: boolean;
  loadFails?: boolean;
}

/** The page: everything the screens read. `screen` is the one shown. */
export interface NotesPage {
  screen: NotesScreen;
  session: { signedIn: boolean; name: string; email: string };
  notes: readonly NoteItem[];
  draft: string;
  saving: boolean;
  /** After a save, the title it kept, for the confirmation. */
  saved: string | null;
  /** Whether the AI suggested the saved title (the confirmation says so). */
  savedByAi: boolean;
  saveError: SaveError | null;
  loading: boolean;
  loadError: boolean;
  /** The tip of the day (published content), when there is one. */
  tip: string | null;
  /** "Suggest a title": off when the product turned AI off, busy while it streams. */
  suggestion: 'idle' | 'busy' | 'ready' | 'off';
  suggestedTitle: string | null;
  /** How many notes this page has saved, to make each one's id and time its own. */
  sequence: number;
  /** The sample's clock, ISO: a saved note takes its time from here (a prototype has no real clock). */
  now: string;
  signIn: SignIn;
  limits: NotesLimits;
}

export type NotesAction =
  | { type: 'draft'; value: string }
  | { type: 'save' }
  | { type: 'saved' }
  | { type: 'save-failed'; reason: SaveError }
  | { type: 'retry-save' }
  | { type: 'online' }
  | { type: 'suggest' }
  | { type: 'suggested'; title: string }
  | { type: 'load' }
  | { type: 'loaded'; notes: readonly NoteItem[] }
  | { type: 'load-failed' }
  | { type: 'open'; screen: NotesScreen }
  | { type: 'email'; value: string }
  | { type: 'password'; value: string }
  | { type: 'sign-in' }
  | { type: 'signed-in'; notes?: readonly NoteItem[] }
  | { type: 'sign-in-failed' }
  | { type: 'signed-out' }
  | { type: 'dismiss' };

/** The first line of a draft, short enough for a title: what a note is called without AI. */
export function titleOf(draft: string): string {
  const first = draft.trim().split('\n')[0]?.trim() ?? '';
  return first.length > 64 ? `${first.slice(0, 61).trimEnd()}…` : first;
}

/** The AI's title for a draft: a fixture, made up here as a model would answer. */
export function suggestedTitleFor(draft: string): string {
  const words = draft.toLowerCase();
  if (words.includes('dentist')) return 'Call the dentist';
  if (words.includes('bike')) return 'Pick up the bike';
  if (words.includes('book')) return 'Book club';
  if (words.includes('grocer') || words.includes('rice') || words.includes('milk'))
    return 'Groceries for Monday';
  if (words.includes('thank')) return 'Thank you notes';
  return titleOf(draft) || 'A new note';
}

/** A saved note's id: stable, synthetic, and different from the sample rows in `data/notes.ts`. */
function noteId(sequence: number): string {
  return `01928c6e-4000-7000-8000-${String(sequence).padStart(12, '0')}`;
}

/** The note a save keeps: the title the person has, the draft's words, and the sample clock. */
function savedNote(page: NotesPage): NoteItem {
  const sequence = page.sequence + 1;
  const at = Date.parse(page.now) + page.sequence * 60_000;
  return {
    id: noteId(sequence),
    title: page.suggestedTitle?.trim() || titleOf(page.draft),
    body: page.draft.trim(),
    createdAt: new Date(at).toISOString(),
  };
}

/** The store's reducer: every button on every screen is one of these actions. */
export function reduce(page: NotesPage, action: NotesAction): NotesPage {
  switch (action.type) {
    case 'draft':
      return {
        ...page,
        draft: action.value,
        saved: null,
        suggestion: 'idle',
        suggestedTitle: null,
      };
    case 'save':
      return page.draft.trim() ? { ...page, saving: true, saved: null, saveError: null } : page;
    case 'saved': {
      if (!page.draft.trim()) return { ...page, saving: false };
      const note = savedNote(page);
      return {
        ...page,
        notes: [note, ...page.notes],
        draft: '',
        saving: false,
        saved: note.title,
        savedByAi: page.suggestion === 'ready',
        saveError: null,
        suggestion: 'idle',
        suggestedTitle: null,
        sequence: page.sequence + 1,
      };
    }
    case 'save-failed':
      return { ...page, saving: false, saveError: action.reason };
    case 'retry-save':
      return page.draft.trim() ? { ...page, saving: true, saveError: null, saved: null } : page;
    case 'online':
      return { ...page, limits: { ...page.limits, offline: false } };
    case 'suggest':
      if (page.suggestion === 'off' || !page.draft.trim()) return page;
      return { ...page, suggestion: 'busy', suggestedTitle: null };
    case 'suggested':
      return { ...page, suggestion: 'ready', suggestedTitle: action.title };
    case 'load':
      return { ...page, loading: true, loadError: false };
    case 'loaded':
      return { ...page, loading: false, loadError: false, notes: action.notes };
    case 'load-failed':
      return { ...page, loading: false, loadError: true };
    case 'open':
      return { ...page, screen: action.screen, saved: null, saveError: null };
    case 'email':
      return { ...page, signIn: { ...page.signIn, email: action.value, error: undefined } };
    case 'password':
      return { ...page, signIn: { ...page.signIn, password: action.value, error: undefined } };
    case 'sign-in':
      return { ...page, signIn: { ...page.signIn, busy: true, error: undefined } };
    case 'signed-in':
      return {
        ...page,
        screen: 'notes',
        session: { ...page.session, signedIn: true },
        ...(action.notes === undefined ? {} : { notes: action.notes }),
        signIn: { ...page.signIn, busy: false, error: undefined },
      };
    case 'sign-in-failed':
      return { ...page, signIn: { ...page.signIn, busy: false, error: 'wrong' } };
    case 'signed-out':
      return {
        ...page,
        screen: 'sign-in',
        session: { ...page.session, signedIn: false },
        signIn: { ...page.signIn, busy: false, error: undefined },
      };
    case 'dismiss':
      return { ...page, saved: null, saveError: null };
  }
}
