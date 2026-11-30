// Made-up inbox items for the v0.6 scenes (version P1): flags, reports, AI drafts, alerts and the
// Overview's numbers. Every person, note and report here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';

type FlagDetail = admin.FlagDetail;
type ReportDetail = admin.ReportDetail;
type DraftDetail = admin.DraftDetail;

export const owner = 'Sam Okafor';

const flag = (n: number, over: Partial<FlagDetail>): FlagDetail => ({
  id: `flag-${n}`,
  displayId: `FLG-${String(n).padStart(4, '0')}`,
  type: 'Test phrase in a note',
  severity: 'medium',
  subject: 'A note matched a watched phrase',
  about: { account: 'Lucía Herrera', profile: null },
  assignee: null,
  raisedAt: '2026-10-12T08:10:00.000Z',
  decision: null,
  decidedBy: null,
  decidedAt: null,
  paged: null,
  note: null,
  ...over,
});

export const highFlag = flag(41, {
  severity: 'high',
  subject: 'A note matched the safety test phrase',
  about: { account: 'Lucía Herrera', profile: 'Mia' },
  raisedAt: '2026-10-12T09:42:00.000Z',
  paged: { at: '2026-10-12T09:42:00.000Z', to: [owner] },
});

export const blockedFlag = flag(40, {
  subject: 'A title suggestion was blocked by the safety check',
  type: 'Blocked AI output',
  about: { account: 'Kofi Mensah', profile: 'Ama' },
  raisedAt: '2026-10-12T07:30:00.000Z',
});

/** Open flags in Safety's order: by severity, then oldest first. */
export const openFlags: FlagDetail[] = [
  highFlag,
  flag(38, { raisedAt: '2026-10-11T16:05:00.000Z', assignee: owner }),
  blockedFlag,
  flag(36, {
    severity: 'low',
    subject: 'Many notes written in a short time',
    type: 'Unusual activity',
    about: { account: 'Kofi Mensah', profile: null },
    raisedAt: '2026-10-10T20:15:00.000Z',
  }),
];

export const decidedFlags: FlagDetail[] = [
  flag(35, {
    decision: 'not_a_concern',
    decidedBy: owner,
    decidedAt: '2026-10-11T10:20:00.000Z',
    raisedAt: '2026-10-10T18:00:00.000Z',
    note: 'The phrase was a quote from a library book. Nothing to do.',
  }),
  flag(33, {
    severity: 'high',
    subject: 'A note matched the safety test phrase',
    decision: 'resolved',
    decidedBy: owner,
    decidedAt: '2026-10-09T14:02:00.000Z',
    raisedAt: '2026-10-09T13:40:00.000Z',
    note: 'Called the parent; they are aware and have it in hand.',
  }),
];

export const resolvedHigh: FlagDetail = {
  ...highFlag,
  decision: 'resolved',
  decidedBy: owner,
  decidedAt: '2026-10-12T10:05:00.000Z',
  note: 'Spoke with the parent by phone. They knew, and the child has support at school.',
};

export const flaggedNote = {
  text: 'Spelling list for Friday. Also the safety test phrase, written here to try the inbox.',
  phrase: 'safety test phrase',
  writtenAt: '2026-10-12T09:41:00.000Z',
};

export const report = (n: number, over: Partial<ReportDetail>): ReportDetail => ({
  id: `report-${n}`,
  displayId: `SUP-${String(n).padStart(4, '0')}`,
  category: 'Something isn’t working',
  from: 'Lucía Herrera',
  locale: 'es',
  receivedAt: '2026-10-12T07:55:00.000Z',
  status: 'open',
  reply: { state: 'drafted', draftId: 'draft-12', displayId: 'DRF-0012' },
  text: 'Cuando guardo una nota en la tableta, a veces desaparece el título sugerido. ¿Es normal?',
  about: 'A session on 12 Oct',
  byProfile: false,
  ...over,
});

export const herreraReport = report(18, {});

/** From a child's profile: shown by its first name. */
export const childReport = report(19, {
  from: 'Ama',
  locale: 'en',
  byProfile: true,
  reply: { state: 'none', why: 'off' },
  receivedAt: '2026-10-12T10:12:00.000Z',
  category: 'Something felt wrong',
  text: 'The page went blank in the middle and I lost my note.',
  about: null,
});

export const openReports: ReportDetail[] = [
  report(17, {
    receivedAt: '2026-10-11T19:20:00.000Z',
    from: 'Kofi Mensah',
    locale: 'en',
    reply: { state: 'drafting' },
    category: 'A question',
  }),
  herreraReport,
  childReport,
];

/** Closed without a reply, with the Owner's note (P1's approval). */
export const closedChildReport = report(19, {
  ...childReport,
  status: 'resolved',
  reply: {
    state: 'closed',
    at: '2026-10-12T11:05:00.000Z',
    by: owner,
    note: 'The note was saved after all; told the family by phone.',
  },
});

export const closedReports: ReportDetail[] = [
  closedChildReport,
  report(15, {
    status: 'resolved',
    from: 'Kofi Mensah',
    locale: 'en',
    receivedAt: '2026-10-09T12:00:00.000Z',
    reply: { state: 'sent', at: '2026-10-09T15:30:00.000Z', by: owner },
  }),
];

export const replyDraft: DraftDetail = {
  id: 'draft-12',
  displayId: 'DRF-0012',
  action: 'Reply to a report',
  dial: 'draft',
  caller: { via: 'agent', name: 'Support replies' },
  askedAt: '2026-10-12T07:56:00.000Z',
  resolution: null,
  resolvedBy: null,
  resolvedAt: null,
  rule: {
    playbook: 'Support',
    text: 'Answer in the reporter’s language. Thank them, say what we know, and never promise a date.',
  },
  fields: [
    { key: 'to', label: 'To', value: 'Lucía Herrera (Spanish)' },
    { key: 'report', label: 'Report', value: 'SUP-0018' },
    {
      key: 'text',
      label: 'Reply',
      long: true,
      editable: true,
      value:
        'Hola, Lucía:\n\nGracias por avisarnos. El título sugerido puede tardar unos segundos en aparecer cuando la conexión es lenta. Ya lo estamos revisando.\n\nUn saludo,\nEl equipo',
    },
  ],
  effects: ['Emails the reply to Lucía Herrera, in Spanish.', 'Closes report SUP-0018.'],
  undo: null,
  audited: true,
};

export const editedReply = {
  text: 'Hola, Lucía:\n\nGracias por avisarnos. Ya encontramos la causa: el título sugerido tarda cuando la conexión es lenta. Lo arreglamos esta semana.\n\nUn saludo,\nSam',
};

export const pauseDraft: DraftDetail = {
  id: 'draft-13',
  displayId: 'DRF-0013',
  action: 'Pause a profile',
  dial: 'ask_first',
  caller: { via: 'mcp', name: 'Claude', for: owner },
  askedAt: '2026-10-12T10:30:00.000Z',
  resolution: null,
  resolvedBy: null,
  resolvedAt: null,
  rule: null,
  fields: [
    { key: 'profile', label: 'Profile', value: 'Ama (Kofi Mensah’s account)' },
    {
      key: 'reason',
      label: 'Reason',
      value: 'The parent asked by email to pause it for two weeks.',
    },
  ],
  effects: ['Ama’s profile is paused: its devices can’t act as it, and sessions don’t start.'],
  undo: 'Resume the profile in People.',
  audited: false,
};

export const sentReply: DraftDetail = {
  ...replyDraft,
  id: 'draft-9',
  displayId: 'DRF-0009',
  askedAt: '2026-10-09T12:01:00.000Z',
  resolution: 'edited',
  resolvedBy: owner,
  resolvedAt: '2026-10-09T15:30:00.000Z',
};

export const finishedDrafts: DraftDetail[] = [
  sentReply,
  {
    ...pauseDraft,
    id: 'draft-8',
    displayId: 'DRF-0008',
    caller: { via: 'api-key', name: 'Nightly script' },
    askedAt: '2026-10-08T02:00:00.000Z',
    resolution: 'rejected',
    resolvedBy: owner,
    resolvedAt: '2026-10-08T09:10:00.000Z',
  },
];

const capAlert: admin.AlertRow = {
  id: 'alert-3',
  displayId: 'ALR-0003',
  title: 'Daily cap reached: Suggest a title',
  detail:
    'Today’s spend reached the $0.50 cap, so titles aren’t suggested until tomorrow’s first call. Raise the cap in AI › Profiles.',
  raisedAt: '2026-10-12T11:02:00.000Z',
  closedAt: null,
  closedBy: null,
};

export const openAlerts: admin.AlertRow[] = [capAlert];

export const closedAlerts: admin.AlertRow[] = [
  {
    ...capAlert,
    id: 'alert-2',
    displayId: 'ALR-0002',
    raisedAt: '2026-10-10T17:40:00.000Z',
    closedAt: '2026-10-11T00:03:00.000Z',
    closedBy: null,
  },
  {
    ...capAlert,
    id: 'alert-1',
    displayId: 'ALR-0001',
    title: 'Daily cap reached: Tutor reply',
    detail:
      'Today’s spend reached the $2.00 cap, so the tutor answers without AI until tomorrow’s first call.',
    raisedAt: '2026-10-07T13:00:00.000Z',
    closedAt: '2026-10-07T13:20:00.000Z',
    closedBy: owner,
  },
];

export const status: admin.OverviewService[] = [
  { key: 'api', name: 'API', status: 'healthy' },
  { key: 'worker', name: 'Worker', status: 'down' },
  { key: 'postgres', name: 'Database', status: 'healthy' },
  { key: 'ai', name: 'AI providers', status: 'degraded' },
  { key: 'email', name: 'Email', status: 'unknown' },
];

export const week: admin.OverviewWeek = {
  from: '2026-10-05',
  to: '2026-10-11',
  activeUsers: 42,
  sessions: 118,
  reports: 3,
  flags: 5,
  aiCostMicro: 2_870_000,
  newErrors: 1,
  summary: {
    writtenAt: '2026-10-12T12:00:00.000Z',
    paragraphs: [
      'A steady week: 42 people were active, six more than the week before, across 118 sessions.',
      'Five flags were raised and four decided; the one still open is high and waits for you. Three reports came in, two answered from AI drafts.',
      'AI cost $2.87, within the caps. The worker stopped on Sunday night and is still down.',
    ],
  },
};
