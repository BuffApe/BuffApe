/** Synthetic notes for the Notes scenes: made up, never copied from real people. */
export const notes = [
  {
    id: '01928c6e-1000-7000-8000-000000000001',
    title: 'Groceries for Sunday',
    body: 'Rice, black beans, plantains, limes and a bag of oranges.',
    createdAt: '2026-10-25T17:42:00.000Z',
  },
  {
    id: '01928c6e-1000-7000-8000-000000000002',
    title: 'Call the dentist',
    body: 'Ask to move Thursday’s check-up to the morning.',
    createdAt: '2026-10-24T14:05:00.000Z',
  },
  {
    id: '01928c6e-1000-7000-8000-000000000003',
    title: 'Book club',
    body: 'Finish chapters 4 to 6 before we meet on the 20th.',
    createdAt: '2026-10-22T19:30:00.000Z',
  },
  {
    id: '01928c6e-1000-7000-8000-000000000004',
    title: 'The bike',
    body: 'The repair shop on Pine has it; pick it up after work on Friday.',
    createdAt: '2026-10-21T08:15:00.000Z',
  },
  {
    id: '01928c6e-1000-7000-8000-000000000005',
    title: 'A quieter morning',
    body: 'Move the alarm to 7:10 and leave the phone in the kitchen. Tea before the news, not after.',
    createdAt: '2026-10-19T21:10:00.000Z',
  },
  {
    id: '01928c6e-1000-7000-8000-000000000006',
    title: 'The whole trip, in case I forget it again',
    body:
      'Leave the spare key with Rosa. The train is at 8:40 from the central station, platform 4, and the ticket is in the top drawer of the desk. Take the small bag: the grey one with the broken zip, not the big suitcase. ' +
      'At the other end, walk to the corner and take the 12 tram; it stops right in front of the hotel, and the reception closes at nine. ' +
      'The room is under my name, not the work account, and breakfast is included. Call Mum when the train leaves, and again when it arrives, so she stops worrying. ' +
      'On Sunday, the market opens at seven and closes at one; the bakery on the corner sells out of the good bread by nine. Bring back the blue bowl from the shop by the bridge if it is still there.',
    createdAt: '2026-10-18T07:05:00.000Z',
  },
  {
    id: '01928c6e-1000-7000-8000-000000000007',
    title: 'Thank you notes',
    body: 'Three: the neighbour who watered the plants, the nurse on Tuesday, and the team at the shop.',
    createdAt: '2026-10-16T12:00:00.000Z',
  },
];

/** The notes that make the list long enough to wrap at 390, newest first. */
export const manyNotes = notes;

/** A single note, for the state after the first one is kept. */
export const oneNote = notes.slice(0, 1);

/** The long note and one short one, for the wrapping state. */
export const longNotes = [notes[5], notes[1]].filter(
  (note): note is (typeof notes)[number] => note !== undefined,
);

/** The first note, kept: for the state just after a save. */
export const savedNotes = [
  {
    id: '01928c6e-4000-7000-8000-000000000001',
    title: 'Groceries for Monday',
    body: 'Oat milk, lemons and a bag of rice.',
    createdAt: '2026-10-26T09:30:00.000Z',
  },
  ...oneNote,
];

/** The tip of the day, as the app reads it (`tip/welcome`, published; the seed's words). */
export const tip = 'Write one thing down today. Short notes are easy to find again.';

/** The same notes as the admin console lists them, each with the account it belongs to (no images). */
export const accountNotes = notes.map((note, i) => ({
  ...note,
  accountId: `01928c6e-2000-7000-8000-00000000000${(i % 3) + 1}`,
  imageId: null,
}));
