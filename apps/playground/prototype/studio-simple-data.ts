// The studio's Prototype step, made simple: the drawn data for docs/plans/studio-simple.md's draft.
// Nothing is wired. Every value travels in the scene's props, so the snapshot reads it as data and
// never as copy that skipped t(). The journeys are the studio sample's own.
import type { JourneyRole } from '../admin/src/prototype/views.ts';
import { studioJourneys } from './studio-sample-journeys.ts';

/** Each look is one drawn moment of the step. */
export type SimpleLook = 'ready' | 'journey' | 'console' | 'comment' | 'problem';

/** The device the preview shows (wide screens; a phone shows the app itself). */
export type SimpleDevice = 'phone' | 'tablet' | 'desktop';

/** The pane a narrow screen opens on. */
export type SimplePane = 'page' | 'agent';

export interface SimpleData {
  agent: string;
  product: { name: string; branch: string; machine: string };
  versions: { approved: string; ready: string };
  journeys: JourneyRole[];
  /** The journey playing, and the step it is on (from 1). */
  playing: { id: string; step: number };
  /** Which screen of the app each step of the playing journey shows. */
  screens: readonly ('welcome' | 'empty' | 'write' | 'suggest' | 'saved')[];
  app: {
    title: string;
    welcome: string;
    start: string;
    empty: string;
    writeTitle: string;
    note: { title: string; body: string };
    suggested: string;
    notes: readonly { title: string; preview: string }[];
  };
  /** The console's journey followed by hand, and its step (from 1). */
  following: { id: string; step: number };
  console: {
    title: string;
    menu: readonly string[];
    heading: string;
    rows: readonly { title: string; detail: string }[];
  };
  /** How many problems the checks found. */
  problems: number;
  problem: { path: string; line: number; message: string };
  chat: {
    you: string;
    reply: string;
    detailsIds: string;
  };
}

export const simpleData: SimpleData = {
  agent: 'Claude Code',
  product: { name: 'Notes', branch: 'c-003-notes-list', machine: 'this computer' },
  versions: { approved: 'v4', ready: 'v5' },
  problems: 1,
  problem: { path: 'prototype/scenes.ts', line: 16, message: 'Text overflows in notes-many.' },
  journeys: studioJourneys,
  playing: { id: 'first-note', step: 3 },
  following: { id: 'find-notes', step: 2 },
  console: {
    title: 'Notes console',
    menu: ['Today', 'Support', 'Notes', 'People', 'Settings'],
    heading: 'Pick the account',
    rows: [
      { title: 'Noor Haddad', detail: '7 notes · last one today' },
      { title: 'Sam Okafor', detail: '1 note · last one on Monday' },
      { title: 'Lena Berg', detail: 'No notes yet' },
    ],
  },
  screens: ['welcome', 'empty', 'write', 'suggest', 'saved'],
  app: {
    title: 'Notes',
    welcome: 'Write it down before it is forgotten.',
    start: 'Write a note',
    empty: 'No notes yet. Your first one takes thirty seconds.',
    writeTitle: 'New note',
    note: { title: 'Groceries for Sunday', body: 'Oat milk, eggs, the good bread, lemons.' },
    suggested: 'Suggested title: Sunday shopping',
    notes: [
      {
        title: 'Groceries for Sunday',
        preview: 'Oat milk, eggs, the good bread, lemons. Ask about the market.',
      },
      {
        title: 'Call the dentist',
        preview: 'Friday after two, or Monday morning. The number is on the card.',
      },
      {
        title: 'Book club',
        preview: 'Chapter nine, the ending. Bring the second copy for Noor.',
      },
    ],
  },
  chat: {
    you: 'The list should show two lines of each note, not one.',
    reply:
      'Done. Each note in the list now shows two lines, so you can tell the Friday one from the Monday one without opening it. Try the first-note journey and tell me what to change.',
    detailsIds:
      'scenes: notes-many, notes-one\njourneys: first-note, keep-a-note\ncomponent: NoteCard',
  },
};
