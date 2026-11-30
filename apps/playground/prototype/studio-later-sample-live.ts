// What Live reads from production's rollups and what the issues say, for Notes: counts only, never
// revenue and never a person. Invented for the drawing; the moment decides which week it is.
import type { Issue, IssuesSample, LiveSample, SeriesPoint } from '../admin/src/prototype/views.ts';

const days = ['20', '21', '22', '23', '24', '25', '26', '27', '28'];
const series = (ns: number[], rel: Record<string, string> = {}): SeriesPoint[] =>
  ns.map((n, i) => ({
    d: `2026-10-${days[i]}`,
    n,
    rel: rel[days[i] ?? ''],
  }));

const costs = (doubled: boolean): LiveSample['costs'] => ({
  month: '2026-10-01',
  rows: [
    { key: 'prod', amount: '$14.20', host: 'notes-prod' },
    { key: 'staging', amount: '$7.10', host: 'notes-staging' },
    { key: 'email', amount: doubled ? '$4.60' : '$0.40', doubled },
    { key: 'ai', amount: doubled ? '$9.80' : '$0.60', doubled },
  ],
  total: doubled ? '$35.70' : '$22.30',
});

export const liveFirst: LiveSample = {
  host: 'notes-prod',
  at: 'notes.example',
  version: '1.0',
  week: ['2026-10-20', '2026-10-26'],
  needYou: 0,
  tiles: [
    { key: 'up', n: '100%', sub: 'checked' },
    { key: 'requests', n: '18.2k', sub: 'week' },
    { key: 'errors', n: '0.04%', sub: 'normal', facts: { normal: 'under 0.1%' } },
    { key: 'response', n: '180 ms', sub: 'p95' },
    { key: 'jobs', n: '0', sub: 'jobs' },
    { key: 'ai', n: '48', sub: 'aiNormal', facts: { normal: '40 to 60' } },
  ],
  keys: [
    {
      label: 'Notes written',
      n: '312',
      unit: 'the first week',
      normal: 'Normal is 30 to 60 a day',
      series: series([34, 52, 41, 48, 57, 36, 44], { '20': '1.0' }),
    },
    {
      label: 'New members',
      n: '41',
      unit: 'the first week',
      normal: 'Normal is 3 to 9 a day',
      series: series([6, 9, 5, 7, 8, 3, 3], { '20': '1.0' }),
    },
  ],
  extensions: [
    {
      name: 'Feedback',
      by: 'BuffCore',
      rows: [
        ['sent', '9'],
        ['closed', '7'],
        ['open', '2'],
      ],
    },
    {
      name: 'Waitlist',
      by: 'BuffCore',
      rows: [
        ['waiting', '12'],
        ['invited', '4'],
        ['referred', '5'],
      ],
    },
  ],
  costs: costs(false),
};

export const liveWatch: LiveSample = {
  ...liveFirst,
  version: '1.0.2',
  week: ['2026-10-22', '2026-10-28'],
  needYou: 4,
  tiles: [
    { key: 'up', n: '99.98%', sub: 'down', facts: { time: '2 minutes', v: '1.0.1' } },
    { key: 'requests', n: '24.6k', sub: 'week' },
    { key: 'errors', n: '0.06%', sub: 'normal', facts: { normal: 'under 0.1%' } },
    { key: 'response', n: '170 ms', sub: 'p95' },
    { key: 'ai', n: '212', sub: 'aiNormal', facts: { normal: '40 to 60' }, odd: true },
    { key: 'deploys', n: '4', sub: 'back' },
  ],
  unusual: [{ key: 'ai', now: '212', normal: '40 to 60 a day', issue: 'i10' }],
  keys: [
    {
      label: 'Notes written',
      n: '382',
      unit: 'since 1.0',
      normal: 'Normal is 30 to 60 a day',
      series: series([34, 52, 41, 48, 57, 36, 44, 61, 49], { '20': '1.0', '23': '1.0.2' }),
    },
    {
      label: 'New members',
      n: '58',
      unit: 'since 1.0',
      normal: 'Normal is 3 to 9 a day',
      series: series([6, 9, 5, 7, 8, 3, 3, 8, 9], { '20': '1.0', '23': '1.0.2' }),
    },
  ],
  extensions: [
    ...liveFirst.extensions.map((e) =>
      e.name === 'Feedback'
        ? {
            ...e,
            rows: [
              ['sent', '31'],
              ['closed', '27'],
              ['open', '4'],
            ] as const,
          }
        : e,
    ),
    { name: 'Payments', by: 'BuffCore', rows: [], waits: 'C-018' },
  ],
  costs: costs(true),
};

const I = (i: Partial<Issue> & Pick<Issue, 'id' | 'kind' | 'title' | 'decide'>): Issue => ({
  state: 'new',
  server: 'prod',
  where: 'Notes app',
  first: '1.0',
  last: '2026-10-28T08:12:00Z',
  ...i,
});

const list: Issue[] = [
  I({
    id: 'i2',
    kind: 'feedback',
    title: 'Can I edit a note after I save it?',
    people: 4,
    times: 4,
    last: '2026-10-27T18:40:00Z',
    words: [
      {
        from: 'M-4K2M9Q',
        day: '2026-10-21',
        text: 'Can I edit a note after I save it? I always find a typo a minute later.',
        passed: true,
      },
      {
        from: 'M-7T3B1X',
        day: '2026-10-22',
        text: 'Wrote a long note on my phone and could not fix one word without writing it all again.',
        passed: true,
      },
      { from: 'M-2H8N4C', day: '2026-10-24', text: 'Please let me change a note.' },
      {
        from: 'M-9R6D2F',
        day: '2026-10-26',
        text: 'I want to add a line to yesterday’s note instead of making a new one.',
      },
    ],
    read: 'Of the four who wrote, two were passed on. Both ask to change a note after saving it. It is C-010, in M3. If you want it sooner, that changes the plan’s direction, so I would draft a revision rather than a fix.',
    readBy: 'Claude Code',
    decide: 'revise',
    change: 'C-010',
  }),
  I({
    id: 'i1',
    kind: 'error',
    title: 'A note with an emoji does not save',
    where: 'Android · Write a note',
    people: 3,
    times: 7,
    failed: 'ValidationError: note is longer than 2000 characters',
    frames: ['notes/length.ts · countCharacters', 'notes/write.tsx · WriteNote'],
    byRelease: [
      ['1.0', 2],
      ['1.0.2', 5],
    ],
    read: 'countCharacters counts an emoji as two characters, and Android’s keyboard adds a hidden one after it, so a note near the limit is refused. One line and a test; it touches notes only.',
    readBy: 'Codex',
    decide: 'fix',
    change: 'C-009',
  }),
  I({
    id: 'i3',
    kind: 'report',
    title: 'In Spanish, the Save button is in English',
    where: 'Write a note',
    people: 1,
    times: 1,
    last: '2026-10-26T11:02:00Z',
    words: [
      {
        from: 'M-5C1W7A',
        day: '2026-10-26',
        text: 'In Spanish the Save button still says Save. The rest is fine.',
      },
    ],
    decide: 'fix',
  }),
  I({
    id: 'i10',
    kind: 'unusual',
    title: 'Suggested titles at four times normal since 1.0.2',
    where: 'AI calls',
    first: '1.0.2',
    normal: '40 to 60 a day',
    now: '212 yesterday',
    series: series([48, 52, 55, 190, 204, 186, 198, 212], { '20': '1.0', '23': '1.0.2' }).map(
      (p) => ({ ...p, odd: p.n > 100 }),
    ),
    read: 'Since 1.0.2, every list reload asks for a title again for notes that have none: C-013’s new day boundary re-runs the suggestion. The same note is titled twice, and each call counts on your AI bill.',
    readBy: 'Codex',
    decide: 'fix',
  }),
  I({
    id: 'i11',
    kind: 'server',
    title: 'notes-prod needs a reboot for security updates',
    where: 'notes-prod',
    first: '2026-10-22',
    decide: 'reboot',
  }),
  I({
    id: 'i8',
    kind: 'error',
    state: 'back',
    title: 'The list shows yesterday’s date after midnight',
    people: 2,
    times: 5,
    failed: 'The day starts in the server’s time zone',
    frames: ['notes/day.ts · startOfDay'],
    byRelease: [
      ['1.0', 9],
      ['1.0.2', 5],
    ],
    read: 'C-013 moved the day to the member’s time zone, but the list caches the day it opened with. Reopening C-013 is the cleanest fix.',
    readBy: 'Codex',
    decide: 'reopen',
    change: 'C-013',
    fixedIn: '1.0.2',
  }),
  I({
    id: 'i6',
    kind: 'error',
    state: 'planned',
    server: 'staging',
    title: 'A Spanish string is missing on staging',
    where: 'Settings',
    people: 0,
    times: 3,
    first: '1.0.3-rc.1',
    decide: 'planned',
    change: 'C-006',
  }),
  I({
    id: 'i4',
    kind: 'error',
    state: 'gone',
    title: 'The list crashes on a note with no text',
    people: 12,
    times: 31,
    decide: 'gone',
    change: 'C-012',
    fixedIn: '1.0.2',
  }),
  I({
    id: 'i7',
    kind: 'error',
    state: 'ignored',
    title: 'Network request failed',
    people: 9,
    times: 14,
    decide: 'ignored',
    ignored: 'Phones losing signal; nothing to fix. Noor, 22 Oct.',
  }),
];

const count = (states: Issue['state'][]) => list.filter((i) => states.includes(i.state)).length;

export const issues: IssuesSample = {
  tab: 'needs',
  list,
  counts: {
    needs: count(['new', 'back']),
    fixing: count(['planned']),
    done: count(['gone', 'ignored']),
  },
  selected: 'i2',
  auto: false,
  host: 'notes-prod',
};
