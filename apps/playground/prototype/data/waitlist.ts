/** Synthetic people for the waitlist extension's scenes: made up, never copied from real people. */
export const waitlistEntries = [
  {
    id: '01928c6e-7000-7000-8000-000000000101',
    email: 'ines.moreno@example.test',
    source: 'newsletter',
    referrals: 3,
    joinedAt: '2026-10-21T08:15:00.000Z',
    confirmedAt: '2026-10-21T08:17:00.000Z',
    invitedAt: null,
  },
  {
    id: '01928c6e-7000-7000-8000-000000000102',
    email: 'tom.becker@example.test',
    source: null,
    referrals: 0,
    joinedAt: '2026-10-20T21:40:00.000Z',
    confirmedAt: null,
    invitedAt: null,
  },
  {
    id: '01928c6e-7000-7000-8000-000000000103',
    email: 'priya.nair@example.test',
    source: 'launch-video',
    referrals: 1,
    joinedAt: '2026-10-19T12:02:00.000Z',
    confirmedAt: '2026-10-19T12:10:00.000Z',
    invitedAt: '2026-10-21T10:00:00.000Z',
  },
  {
    id: '01928c6e-7000-7000-8000-000000000104',
    email: 'sam.okafor@example.test',
    source: 'newsletter',
    referrals: 0,
    joinedAt: '2026-10-18T07:30:00.000Z',
    confirmedAt: '2026-10-18T07:31:00.000Z',
    invitedAt: null,
  },
];

/** The counts above the list, and sign-ups by source. */
export const waitlistSummary = {
  waiting: 214,
  unconfirmed: 37,
  invited: 50,
  sources: [
    { source: 'newsletter', joined: 162, invited: 31 },
    { source: null, joined: 98, invited: 14 },
    { source: 'launch-video', joined: 41, invited: 5 },
  ],
};

/** One person's status page. */
export const waitlistStatus = {
  place: 12,
  waiting: 214,
  referrals: 2,
  referralLink: 'https://playground.example.test/waitlist?ref=k7m2q9xd',
};
