// The studio's prototype sample for Notes: C-003, the notes list, with its versions, its comment, the
// lanes of changes being built, and what the console is made of. The apps are the playground's own
// scenes (the real app and the real console), named here by key.
import type { ProtoSample } from '../admin/src/prototype/views.ts';

export const studioProto: ProtoSample = {
  change: { id: 'C-003', name: 'The notes list', branch: 'c-003-notes-list' },
  scenes: {
    app: 'notes-many',
    empty: 'notes-empty',
    loading: 'notes-loading',
    error: 'notes-load-failed',
    console: 'admin-notes',
    tablet: 'notes-tablet',
  },
  stepScenes: ['first-note', 'notes-empty', 'notes-one', 'notes-suggesting', 'notes-saved'],
  others: [
    { scene: 'sign-in', label: 'Sign in' },
    { scene: 'settings', label: 'Settings' },
    { scene: 'notes-load-failed', label: 'The list did not load' },
  ],
  versions: [
    { v: 'v1', commit: '3e7a910', why: 'First draft from the journeys' },
    { v: 'v2', commit: '8f3c2a1', why: 'The list shows two lines of each note (Noor’s comment)' },
  ],
  approved: {
    by: 'Noor Haddad <noor@example.test>',
    at: '2026-10-27T16:42:00Z',
    commit: '8f3c2a1',
    fingerprint: '4b19e0c2',
    file: 'prototype/versions/C-003.json',
  },
  comment: {
    component: 'NoteCard',
    screen: 'Notes',
    text: 'Show two lines of each note, not one: I want to tell the Friday one from the Monday one without opening it.',
  },
  lanes: [
    {
      id: 'C-005',
      name: 'Suggested titles',
      branch: 'c-005-suggested-titles',
      screens: 'Notes: the suggested title under the field',
      agent: 'Codex',
      phase: 'building',
    },
    {
      id: 'C-006',
      name: 'Larger text, two languages',
      branch: 'c-006-text-size',
      screens: 'Settings, and Notes at 130%',
      agent: 'Claude Code',
      phase: 'prototype',
      since: '1.0.1',
      behind: [
        { id: 'C-012', what: 'The list says when it is empty and when it could not load' },
        {
          id: 'C-005',
          what: 'Notes: the field gains a suggested title; Note gains a title source',
        },
      ],
    },
    {
      id: 'C-011',
      name: 'Two lines of each note',
      branch: 'c-011-two-lines',
      screens: 'Notes: each note shows two lines',
      agent: 'Claude Code',
      phase: 'prototype',
    },
  ],
  merged: { count: 6, live: 4 },
  parts: [
    { name: 'Support › Notes', from: 'product' },
    { name: 'Overview', from: 'buffcore' },
    { name: 'People', from: 'buffcore' },
    { name: 'Services', from: 'buffcore' },
    { name: 'Audit log', from: 'buffcore' },
    { name: 'Feedback', from: 'extension' },
    { name: 'Waitlist', from: 'extension' },
  ],
  diffs: {
    screens: '14 scenes, 1 changed: Notes',
    data: 'Note.preview added. Nothing removed.',
    design: 'No token changed. 1 component changed: NoteCard',
  },
  record: 'This version never changes. A new comment starts v3.',
  data: [
    { entity: 'Account', fields: 'email, name, language', rows: ['ana.rivera@example.test'] },
    {
      entity: 'Note',
      fields: 'title, body, createdAt, account',
      added: 'preview',
      rows: ['Groceries for Sunday', 'Call the dentist', 'Book club'],
    },
  ],
};
