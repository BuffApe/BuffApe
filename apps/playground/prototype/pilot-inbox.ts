// BuffCore's v0.6 inbox and Overview (version P1, "Inbox and Overview") as scenes and flows, with
// the made-up items in `data/pilot-inbox.ts`: Safety (a flag with the playground's panel, and its
// decision asked first), Support (a report and its reply), AI drafts (Approve, Edit and send,
// Reject, each asked first), Alerts, and the Overview; replying by hand is in `pilot-reply.ts`.
// Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  blockedFlag,
  closedAlerts,
  closedChildReport,
  closedReports,
  decidedFlags,
  editedReply,
  finishedDrafts,
  flaggedNote,
  herreraReport,
  highFlag,
  openAlerts,
  openFlags,
  openReports,
  pauseDraft,
  replyDraft,
  resolvedHigh,
  sentReply,
  status,
  week,
} from './data/pilot-inbox.ts';
import { pilotReplyFlow, pilotReplyScenes } from './pilot-reply.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const list = { tab: 'open', onTab: tap, onOpen: tap } as const;
const closed = { ...list, tab: 'closed' } as const;
const decision = {
  decision: 'resolved',
  note: 'Spoke with the parent by phone. They knew, and the child has support at school.',
} as const;

const overview = {
  pinned: [highFlag],
  needs: { safety: 4, high: 1, support: 3, drafts: 2, alerts: 1, reviews: 1 },
  spend: { todayMicro: 410_000, capMicro: 500_000, monthMicro: 9_640_000 },
  status,
  week,
  onOpen: tap,
  onOpenFlag: tap,
};

export const pilotInboxScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'overview',
    title: 'Overview · a high flag pinned, what waits, AI spend, status and the week',
    surface: 'admin',
    view: 'OverviewView',
    props: overview,
  },
  {
    key: 'overview-quiet',
    title: 'Overview · nothing waiting, no AI, the first week not over yet',
    surface: 'admin',
    view: 'OverviewView',
    props: {
      ...overview,
      pinned: [],
      needs: { safety: 0, high: 0, support: 0, drafts: null, alerts: 0, reviews: 0 },
      spend: null,
      status: status.map((s) => ({ ...s, status: 'healthy' as const })),
      week: null,
    },
  },
  {
    key: 'overview-numbers-only',
    title: 'Overview · the week as numbers alone (writing the summary is off)',
    surface: 'admin',
    view: 'OverviewView',
    props: { ...overview, pinned: [], week: { ...week, summary: null } },
  },
  {
    key: 'safety',
    title: 'Inbox › Safety · open flags, by severity then oldest',
    surface: 'admin',
    view: 'SafetyView',
    props: { ...list, flags: openFlags },
  },
  {
    key: 'safety-empty',
    title: 'Inbox › Safety · nothing waiting',
    surface: 'admin',
    view: 'SafetyView',
    props: { ...list, flags: [] },
  },
  {
    key: 'safety-decided',
    title: 'Inbox › Safety › Decided · each with its decision',
    surface: 'admin',
    view: 'SafetyView',
    props: { ...closed, flags: decidedFlags },
  },
  {
    key: 'flag',
    title: 'Inbox › Safety › a high flag · paged, the product’s panel, the decision (audited)',
    surface: 'admin',
    view: 'FlagWithNote',
    props: { flag: highFlag, note: flaggedNote },
  },
  {
    key: 'flag-deciding',
    title: 'Inbox › Safety › a high flag · decision and note written',
    surface: 'admin',
    view: 'FlagWithNote',
    props: { flag: highFlag, note: flaggedNote, draft: decision },
  },
  {
    key: 'flag-asking',
    title: 'Inbox › Safety › a high flag · closing it asks first',
    surface: 'admin',
    view: 'FlagWithNote',
    props: { flag: highFlag, note: flaggedNote, draft: decision, asking: true },
  },
  {
    key: 'flag-not-a-concern-asking',
    title: 'Inbox › Safety › a flag with no panel · Not a concern asks first',
    surface: 'admin',
    view: 'FlagScene',
    props: {
      flag: blockedFlag,
      draft: { decision: 'not_a_concern', note: 'The suggestion was blocked as it should be.' },
      asking: true,
    },
  },
  {
    key: 'flag-resolved',
    title: 'Inbox › Safety › a resolved flag · who decided, when, and the note',
    surface: 'admin',
    view: 'FlagWithNote',
    props: { flag: resolvedHigh, note: flaggedNote },
  },
  {
    key: 'support',
    title: 'Inbox › Support · open reports and where each reply stands',
    surface: 'admin',
    view: 'SupportView',
    props: { ...list, reports: openReports },
  },
  {
    key: 'support-closed',
    title: 'Inbox › Support › Closed · replied',
    surface: 'admin',
    view: 'SupportView',
    props: { ...closed, reports: closedReports },
  },
  {
    key: 'report',
    title: 'Inbox › Support › a report · its text and the drafted reply (audited)',
    surface: 'admin',
    view: 'ReportView',
    props: { report: herreraReport, onBack: tap, onOpenDraft: tap },
  },
  ...pilotReplyScenes,
  {
    key: 'report-closed',
    title: 'Inbox › Support › a report closed without a reply · who, when, and the note',
    surface: 'admin',
    view: 'ReportView',
    props: { report: closedChildReport, onBack: tap, onOpenDraft: tap },
  },
  {
    key: 'drafts',
    title: 'Inbox › AI drafts · waiting, with who asked and the dial',
    surface: 'admin',
    view: 'DraftsView',
    props: { ...list, drafts: [replyDraft, pauseDraft] },
  },
  {
    key: 'drafts-finished',
    title: 'Inbox › AI drafts › Finished · sent with edits, rejected',
    surface: 'admin',
    view: 'DraftsView',
    props: { ...closed, drafts: finishedDrafts },
  },
  {
    key: 'draft-reply',
    title: 'Inbox › AI drafts › a reply (Draft) · the rule it cites, the text to edit (audited)',
    surface: 'admin',
    view: 'DraftScene',
    props: { draft: replyDraft },
  },
  {
    key: 'draft-reply-sending',
    title: 'Inbox › AI drafts › a reply · edited, sending asks first',
    surface: 'admin',
    view: 'DraftScene',
    props: { draft: replyDraft, edits: editedReply, asking: 'approve' },
  },
  {
    key: 'draft-ask-first-approving',
    title: 'Inbox › AI drafts › pause a profile (Ask first, from MCP) · approving asks first',
    surface: 'admin',
    view: 'DraftScene',
    props: { draft: pauseDraft, asking: 'approve' },
  },
  {
    key: 'draft-rejecting',
    title: 'Inbox › AI drafts › pause a profile · rejecting asks first',
    surface: 'admin',
    view: 'DraftScene',
    props: { draft: pauseDraft, asking: 'reject' },
  },
  {
    key: 'draft-finished',
    title: 'Inbox › AI drafts › a reply sent with edits',
    surface: 'admin',
    view: 'DraftScene',
    props: { draft: sentReply },
  },
  {
    key: 'alerts',
    title: 'Inbox › Alerts · a daily cap reached',
    surface: 'admin',
    view: 'AlertsView',
    props: { ...list, alerts: openAlerts },
  },
  {
    key: 'alerts-empty',
    title: 'Inbox › Alerts · none',
    surface: 'admin',
    view: 'AlertsView',
    props: { ...list, alerts: [] },
  },
  {
    key: 'alerts-closed',
    title: 'Inbox › Alerts › Closed · by itself, and by a person',
    surface: 'admin',
    view: 'AlertsView',
    props: { ...closed, alerts: closedAlerts },
  },
];

export const pilotInboxFlows: Flow[] = [
  {
    key: 'high-flag',
    title: 'A high flag, from the Overview to resolved',
    steps: [
      {
        scene: 'overview',
        caption: 'The high flag is pinned on the Overview until it is resolved.',
      },
      { scene: 'safety', caption: 'Safety lists it first: highest severity, then oldest.' },
      {
        scene: 'flag',
        caption: 'Its page is a recorded read, with the product’s panel in context.',
      },
      { scene: 'flag-deciding', caption: 'The Owner chooses Resolved and writes the note.' },
      {
        scene: 'flag-asking',
        caption: 'Closing it says what changes and that it can’t be undone.',
      },
      { scene: 'flag-resolved', caption: 'Closed: who decided, when, and the note.' },
    ],
  },
  {
    key: 'report-reply',
    title: 'A report answered from AI drafts',
    steps: [
      {
        scene: 'support',
        caption: 'A report arrives; its reply is drafted in the reporter’s language.',
      },
      { scene: 'report', caption: 'The report’s page (recorded) leads to the draft.' },
      {
        scene: 'draft-reply',
        caption: 'The draft cites the playbook’s rule; the Owner edits the text.',
      },
      {
        scene: 'draft-reply-sending',
        caption: 'Sending asks first: the email goes and the report closes.',
      },
    ],
  },
  pilotReplyFlow,
];
