// Notes' journeys (plan/journeys.md): a base state and, for each step, the screen it lands on, its
// caption and the actions that produce it from the step before. The panel plays them; the tests
// replay them. A branch that matters is another state or another journey.
import type { PrototypeJourney } from '@buffcore/app-shell/prototype';
import { manyNotes, oneNote } from './data/notes.ts';
import type { NotesState } from './seeds.ts';
import type { NotesAction, NotesScreen } from './store.ts';

export const NOTES_JOURNEYS: readonly PrototypeJourney<NotesState, NotesScreen, NotesAction>[] = [
  {
    key: 'first-note',
    role: 'playground.prototype.role.member',
    title: 'playground.prototype.j1.title',
    base: 'first-run',
    steps: [
      { screen: 'first-note', caption: 'playground.prototype.j1.one', actions: [] },
      {
        screen: 'notes',
        caption: 'playground.prototype.j1.two',
        actions: [{ type: 'open', screen: 'notes' }],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j1.three',
        actions: [
          { type: 'draft', value: 'Oat milk, lemons and a bag of rice.' },
          { type: 'suggest' },
        ],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j1.four',
        actions: [{ type: 'suggested', title: 'Groceries for Monday' }],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j1.five',
        actions: [{ type: 'save' }, { type: 'saved' }],
      },
    ],
  },
  {
    key: 'keep-a-note',
    role: 'playground.prototype.role.member',
    title: 'playground.prototype.j2.title',
    base: 'one',
    steps: [
      { screen: 'notes', caption: 'playground.prototype.j2.one', actions: [] },
      {
        screen: 'notes',
        caption: 'playground.prototype.j2.two',
        actions: [
          { type: 'draft', value: 'Pick up the bike from the repair shop on Friday.' },
          { type: 'suggest' },
        ],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j2.three',
        actions: [{ type: 'suggested', title: 'Pick up the bike' }],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j2.four',
        actions: [{ type: 'save' }, { type: 'saved' }],
      },
    ],
  },
  {
    key: 'bigger-text',
    role: 'playground.prototype.role.member',
    title: 'playground.prototype.j3.title',
    base: 'long',
    steps: [
      { screen: 'notes', caption: 'playground.prototype.j3.one', actions: [] },
      {
        screen: 'notes',
        caption: 'playground.prototype.j3.two',
        actions: [],
        look: { scale: 1.3 },
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j3.three',
        actions: [],
        look: { scale: 1 },
      },
    ],
  },
  {
    key: 'saving-fails',
    role: 'playground.prototype.role.member',
    title: 'playground.prototype.j4.title',
    base: 'offline',
    steps: [
      { screen: 'notes', caption: 'playground.prototype.j4.one', actions: [] },
      {
        screen: 'notes',
        caption: 'playground.prototype.j4.two',
        actions: [{ type: 'retry-save' }, { type: 'save-failed', reason: 'offline' }],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j4.three',
        actions: [{ type: 'online' }, { type: 'retry-save' }, { type: 'saved' }],
      },
    ],
  },
  {
    key: 'slow-load',
    role: 'playground.prototype.role.member',
    title: 'playground.prototype.j5.title',
    base: 'load-failed',
    steps: [
      { screen: 'notes', caption: 'playground.prototype.j5.one', actions: [] },
      {
        screen: 'notes',
        caption: 'playground.prototype.j5.two',
        actions: [{ type: 'load' }, { type: 'loaded', notes: manyNotes }],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j5.three',
        actions: [],
      },
    ],
  },
  {
    key: 'sign-in',
    role: 'playground.prototype.role.member',
    title: 'playground.prototype.j6.title',
    base: 'signed-out',
    steps: [
      { screen: 'sign-in', caption: 'playground.prototype.j6.one', actions: [] },
      {
        screen: 'sign-in',
        caption: 'playground.prototype.j6.two',
        actions: [
          { type: 'password', value: 'not-the-password' },
          { type: 'sign-in' },
          { type: 'sign-in-failed' },
        ],
      },
      {
        screen: 'sign-in',
        caption: 'playground.prototype.j6.three',
        actions: [
          { type: 'password', value: 'correct-horse' },
          { type: 'sign-in' },
          { type: 'signed-in', notes: oneNote },
        ],
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j6.four',
        actions: [{ type: 'open', screen: 'notes' }],
      },
    ],
  },
  {
    key: 'another-language',
    title: 'playground.prototype.j7.title',
    base: 'settings',
    steps: [
      { screen: 'settings', caption: 'playground.prototype.j7.one', actions: [] },
      {
        screen: 'settings',
        caption: 'playground.prototype.j7.two',
        actions: [],
        look: { locale: 'es' },
      },
      {
        screen: 'notes',
        caption: 'playground.prototype.j7.three',
        actions: [{ type: 'open', screen: 'notes' }],
        look: { locale: 'es' },
      },
    ],
  },
];

/** The notes that make the list long enough to wrap at 390, for the journeys' tests. */
export const MANY_NOTES = manyNotes;
