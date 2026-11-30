// Replying to a report by hand (v0.6 S18b) as scenes and a flow: where no draft waits, the report's
// page says why (drafting off, reports kept from AI, a draft rejected, or left to a person), and the
// Owner writes the reply in the report's language; Send asks first, then the email goes and the
// report closes. Made-up reports in `data/pilot-reply.ts`. Part of `pilot-inbox.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { childReport } from './data/pilot-inbox.ts';
import {
  declinedReport,
  englishReply,
  keptReport,
  rejectedChildReport,
  repliedReport,
  spanishReply,
} from './data/pilot-reply.ts';

const page = 'Inbox › Support › a report';

export const pilotReplyScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'report-no-draft',
    title: `${page} from a child’s profile · drafting is off, write a reply`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: childReport },
  },
  {
    key: 'report-kept',
    title: `${page} · reports are kept from AI, so no draft: write a reply`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: keptReport },
  },
  {
    key: 'report-declined',
    title: `${page} · AI left it to a person`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: declinedReport },
  },
  {
    key: 'report-writing',
    title: `${page} · a reply written in Spanish, the language the member wrote in`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: keptReport, reply: spanishReply },
  },
  {
    key: 'report-reply-asking',
    title: `${page} · sending the reply asks first`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: keptReport, reply: spanishReply, sending: 'asking' },
  },
  {
    key: 'report-reply-sending',
    title: `${page} · sending`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: keptReport, reply: spanishReply, sending: 'busy' },
  },
  {
    key: 'report-replied',
    title: `${page} · the reply sent, the report closed`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: repliedReport, sent: true },
  },
  {
    key: 'report-profile-writing',
    title: `${page} from a child’s profile · the draft was rejected; the members get the reply`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: rejectedChildReport, reply: englishReply },
  },
  {
    key: 'report-reply-unreachable',
    title: `${page} from a child’s profile · refused: nobody left to email`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: rejectedChildReport, reply: englishReply, sending: 'unreachable' },
  },
  {
    key: 'report-closing',
    title: `${page} · closing it without a reply, with a note`,
    surface: 'admin',
    view: 'ReportScene',
    props: { report: childReport, note: 'The note was saved after all.' },
  },
];

export const pilotReplyFlow: Flow = {
  key: 'report-reply-by-hand',
  title: 'A report answered by hand, where no draft comes',
  steps: [
    {
      scene: 'report-kept',
      caption: 'This product keeps reports from AI, so the page says no draft will come.',
    },
    {
      scene: 'report-writing',
      caption: 'The Owner writes the reply in Spanish, the language the member wrote in.',
    },
    {
      scene: 'report-reply-asking',
      caption: 'Sending asks first: who is emailed, that the report closes, and no undo.',
    },
    { scene: 'report-reply-sending', caption: 'Sending.' },
    { scene: 'report-replied', caption: 'Sent: the report is closed as replied.' },
  ],
};
