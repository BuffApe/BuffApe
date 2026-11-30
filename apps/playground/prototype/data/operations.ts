// Made-up operations for the v0.6 scenes (version P2): status, the `apps` switch, dials,
// playbooks, analytics and translations. Every person and number here is invented.
import type { SwitchRow } from '@buffcore/contracts/ops';
import type * as admin from '../../admin/src/prototype/views.ts';
import { ANA, LUIS, names } from './content.ts';
import { switches } from './switches.ts';

export { names };

/** Now, in the scenes: Tuesday 13 Oct 2026, 14:30 UTC. */
export const NOW = '2026-10-13T14:30:00.000Z';
const ago = (seconds: number) => new Date(Date.parse(NOW) - seconds * 1000).toISOString();

export const status: admin.StatusViewData = {
  checkedAt: NOW,
  processes: [
    { key: 'api', name: 'API', status: 'healthy', lastSeenAt: ago(6) },
    { key: 'worker', name: 'Worker', status: 'down', lastSeenAt: ago(380) },
  ],
  stores: [
    { key: 'database', status: 'healthy' },
    { key: 'redis', status: 'healthy' },
  ],
  traffic: [
    { key: 'anthropic', name: 'Anthropic', kind: 'ai', status: 'healthy', total: 48, failed: 0 },
    {
      key: 'google-vertex',
      name: 'Google Vertex AI',
      kind: 'ai',
      status: 'degraded',
      total: 20,
      failed: 5,
    },
    { key: 'email', name: 'Resend', kind: 'email', status: 'healthy', total: 6, failed: 0 },
    {
      key: 'push',
      name: 'Firebase Cloud Messaging (Android)',
      kind: 'push',
      status: 'unknown',
      total: 0,
      failed: 0,
    },
  ],
  backups: [
    {
      kind: 'backup',
      status: 'healthy',
      lastRunAt: '2026-10-13T03:00:00.000Z',
      lastOkAt: '2026-10-13T03:00:00.000Z',
      reason: null,
    },
    {
      kind: 'restore_test',
      status: 'healthy',
      lastRunAt: '2026-10-11T04:00:00.000Z',
      lastOkAt: '2026-10-11T04:00:00.000Z',
      reason: null,
    },
  ],
  // A check that answers a list: a line per AI purpose, each its own name, state, value and age.
  modules: [
    {
      key: 'notes',
      name: 'Notes',
      lines: [
        {
          key: 'notes.purposes.notes.title',
          name: 'notes.title',
          status: 'degraded',
          value: '9 calls, 2 failed',
          lastSeenAt: ago(95),
        },
        {
          key: 'notes.purposes.notes.tips',
          name: 'notes.tips',
          status: 'healthy',
          value: '4 calls, 0 failed',
          lastSeenAt: ago(310),
        },
        {
          key: 'notes.purposes.more',
          name: 'and 3 more',
          status: 'healthy',
        },
      ],
    },
  ],
};

/** Just started: the worker never heard from, no traffic yet, a backup failed, never tested. */
export const statusFresh: admin.StatusViewData = {
  ...status,
  processes: [
    { key: 'api', name: 'API', status: 'healthy', lastSeenAt: ago(4) },
    { key: 'worker', name: 'Worker', status: 'unknown', lastSeenAt: null },
  ],
  modules: [
    {
      key: 'notes',
      name: 'Notes',
      lines: [{ key: 'notes.purposes', name: 'AI purposes', status: 'off' }],
    },
  ],
  traffic: status.traffic.map((s) => ({ ...s, status: 'unknown' as const, total: 0, failed: 0 })),
  backups: [
    {
      kind: 'backup',
      status: 'down',
      lastRunAt: '2026-10-13T03:00:00.000Z',
      lastOkAt: null,
      reason: 'bad_key',
    },
    { kind: 'restore_test', status: 'unknown', lastRunAt: null, lastOkAt: null, reason: null },
  ],
};

/** The playground's switches with the `apps` switch (maintenance mode) on. */
const apps: SwitchRow = {
  key: 'apps',
  kind: 'module',
  description: 'The apps show the maintenance notice; the console keeps working.',
  off: false,
  changedAt: null,
  changedBy: null,
};
// Every change by someone with a name here (the v0.3 scenes keep a former operator's ID).
export const withApps: SwitchRow[] = [
  apps,
  ...switches.map((s) => ({ ...s, changedBy: s.changedBy ? LUIS : null })),
];

export const BACK_BY = '2026-10-13T15:30:00.000Z';

/** The apps switched off by Ana Rivera, back by 15:30. */
export const appsOff: SwitchRow[] = withApps.map((s) =>
  s.key === 'apps' ? { ...s, off: true, changedAt: NOW, changedBy: ANA, backBy: BACK_BY } : s,
);

export const dials: admin.DialRow[] = [
  {
    key: 'inbox.reply_to_report',
    action: 'Reply to a report',
    risk: 'high',
    alwaysHuman: false,
    dial: 'draft',
    changed: null,
    records: { approved: 4, edited: 9, rejected: 1 },
  },
  {
    key: 'profiles.pause_profile',
    action: 'Pause a profile',
    risk: 'high',
    alwaysHuman: true,
    dial: 'ask_first',
    changed: { by: 'Ana Rivera', at: '2026-10-09T10:12:00.000Z' },
    records: { approved: 1, edited: 0, rejected: 2 },
  },
  {
    key: 'identity.resend_email_check',
    action: 'Resend the email check',
    risk: 'low',
    alwaysHuman: false,
    dial: 'ask_first',
    changed: null,
    records: { approved: 3, edited: 0, rejected: 0 },
  },
  {
    key: 'notes.archive_note',
    action: 'Archive a note',
    risk: 'low',
    alwaysHuman: false,
    dial: 'off',
    changed: { by: 'Luis Ortega', at: '2026-10-07T16:40:00.000Z' },
    records: { approved: 0, edited: 0, rejected: 0 },
  },
];

export const playbooks: admin.PlaybookRow[] = [
  {
    key: 'support',
    title: 'Support',
  },
  {
    key: 'safety',
    title: 'Safety flags',
  },
];

/** The playground's support playbook (a shortened copy of `playbooks/support.md`). */
export const supportPlaybook: admin.PlaybookDetail = {
  ...(playbooks[0] as admin.PlaybookRow),
  body: `# Support

How the playground answers a member's "Report a problem". People read this file; drafted replies and an operator's AI assistant follow it.

## Replying to a report

- Reply in the member's language, in two to four short sentences. Thank them once, say what you understood, and say what happens next.
- Never promise a date or a fix the team hasn't agreed. "We're looking into it" is honest; "fixed tomorrow" is not.
- Never ask for a password, a code or payment details, and never repeat anything personal the member wrote.

## What to say

- **A note is lost or wrong:** say the team will check and write back.
- **Anything about someone's safety:** don't draft a reply. Leave it for a person.

## When to close it

Close the report when the reply is sent and nothing is left to do.`,
};

/** Thirty days to 13 Oct, a weekly rhythm with quiet weekends. */
const days = (base: number, swing: number) =>
  Array.from({ length: 30 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 8, 14 + i));
    const weekend = day.getUTCDay() === 0 || day.getUTCDay() === 6;
    const grow = Math.round((i / 29) * swing);
    return {
      day: day.toISOString().slice(0, 10),
      value: Math.max(0, (weekend ? Math.round(base * 0.45) : base) + grow - (i === 29 ? 12 : 0)),
    };
  });

export const analytics: admin.AnalyticsData = {
  from: '2026-09-14',
  to: '2026-10-13',
  activity: ['app_opened'],
  active: { day: 31, week: 58, month: 86, daily: days(30, 13) },
  sessions: {
    count: 412,
    minutes: 6_180,
    daily: days(12, 6),
    dailyMinutes: days(180, 70),
  },
  languages: [
    { locale: 'en', people: 61 },
    { locale: 'es', people: 25 },
  ],
};

export const coverage: admin.LanguageCoverage[] = [
  {
    locale: 'en',
    source: true,
    strings: { total: 1_284, missing: 0 },
    content: { total: 14, missing: 0, outdated: 0 },
  },
  {
    locale: 'es',
    source: false,
    strings: { total: 1_284, missing: 3 },
    content: { total: 14, missing: 1, outdated: 2 },
  },
];

export const spanishGaps: admin.LanguageGaps = {
  coverage: coverage[1] as admin.LanguageCoverage,
  // The app's strings: the console hasn't the app's catalog, so only their keys show.
  strings: [
    { key: 'playground.notes.archive', english: null },
    { key: 'playground.notes.archived', english: null },
    { key: 'playground.admin.notes.export', english: 'Export' },
  ],
  content: [
    {
      id: 'item-welcome',
      key: 'welcome',
      kind: 'Tip',
      state: 'outdated',
    },
    {
      id: 'item-weekend',
      key: 'weekend-reminder',
      kind: 'Tip',
      state: 'outdated',
    },
    {
      id: 'item-focus',
      key: 'focus',
      kind: 'Tip',
      state: 'missing',
    },
  ],
};

export { ANA, LUIS };
