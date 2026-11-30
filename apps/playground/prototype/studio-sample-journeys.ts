// Notes' journeys for the studio: `plan/journeys.md`'s seven, and the one the console plays.
import type { JourneyRole } from '../admin/src/prototype/views.ts';

export const studioJourneys: JourneyRole[] = [
  {
    role: 'Member',
    where: 'app',
    journeys: [
      {
        id: 'first-note',
        name: 'Write the first note',
        steps: ['The welcome', 'The empty list', 'Write a note', 'A title is suggested', 'Saved'],
        data: 'Creates a Note; asks for a suggested title',
      },
      {
        id: 'keep-a-note',
        name: 'Keep a note',
        steps: ['The list', 'Write a note', 'The title arrives', 'Saved'],
        data: 'Creates a Note',
      },
      {
        id: 'bigger-text',
        name: 'Read with bigger text',
        steps: ['The long note', 'At 130%', 'Back to 100%'],
        data: 'Reads Notes; changes only how the person sees them',
      },
      {
        id: 'save-fails',
        name: 'When saving fails',
        steps: ['The error', 'Retry while offline', 'Back online, retry'],
        data: 'Keeps the draft; creates a Note on retry',
      },
      {
        id: 'load-fails',
        name: 'The list did not load',
        steps: ['The error', 'Retry', 'The notes arrive'],
        data: 'Reads Notes',
      },
      {
        id: 'sign-in-again',
        name: 'Sign in again',
        steps: ['Sign in', 'A wrong password', 'The right one', 'The list'],
        data: 'Reads the Account and its Notes',
      },
      {
        id: 'language',
        name: 'Another language',
        steps: ['Settings', 'Spanish', 'The notes in Spanish'],
        data: 'Changes the Account’s language',
      },
    ],
  },
  {
    role: 'Support',
    where: 'console',
    journeys: [
      {
        id: 'find-notes',
        name: 'Find a member’s notes',
        steps: ['Support › Notes', 'Pick the account', 'Read its notes'],
        data: 'Reads one Account’s Notes; the read is audited',
      },
    ],
  },
];
