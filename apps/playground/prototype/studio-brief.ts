// The studio's Brief, short first, with a long brief: the page at 1440 and on a phone, Must have
// open to read, and the whole brief. The brief is read from its Markdown by the studio's own reader
// (the summaries under each heading, the first sentence where there is none).
import type { SceneInput } from '@buffcore/config';
import { briefShort } from '../../../packages/admin-shell/src/workbench/app/brief-short.ts';
import type { StudioLoopProps } from '../../../packages/admin-shell/src/workbench/studio/loop/StudioLoop.tsx';
import { parseBrief } from '../../../packages/cli/src/commands/ui/plan-brief.ts';
import type * as admin from '../admin/src/prototype/views.ts';
import type { LoopSample } from '../admin/src/prototype/views.ts';
import { longBrief } from './studio-brief-text.ts';
import { studioSample } from './studio-sample.ts';

const brief = briefShort(parseBrief(longBrief));

const sample: LoopSample = {
  ...studioSample,
  product: { ...studioSample.product, name: 'Lantern' },
  brief: {
    ...brief,
    questions: [
      {
        question: 'Do volunteers need an account?',
        answer: 'No: a code by text or email, every time.',
      },
      {
        question: 'Which languages from day one?',
        answer: 'English and Spanish, chosen by each volunteer.',
      },
      ...brief.questions,
    ],
  },
  talk: {
    ...studioSample.talk,
    brief: [
      {
        from: 'you',
        text: 'An app for our food bank’s volunteers: they pick shifts, and I stop chasing people in the group chat.',
      },
      {
        from: 'agent',
        text: 'Got it. I’ve written plan/brief.md, with a one-line summary under each heading so the Brief reads short.',
      },
      {
        from: 'agent',
        text: 'One thing I still need: how far ahead can an organizer post shifts? Up to a month, or a whole season?',
      },
    ],
  },
};

const notThis = [
  'Payroll, or anything that pays people.',
  'Selling, sharing or training on volunteers’ details.',
  'Assigning shifts: people choose their own.',
];

const scenes: [string, string, NonNullable<StudioLoopProps['brief']>['reading'], boolean][] = [
  ['long', 'Brief: a long brief, short first', undefined, true],
  ['read-must', 'Brief: Must have, open to read', 'must', true],
  ['read-whole', 'Brief: the whole brief, open to read', 'whole', false],
];

export const studioBriefScenes: SceneInput<{ admin: typeof admin }>[] = scenes.flatMap(
  ([key, title, reading, phone]) =>
    [false, ...(phone ? [true] : [])].map((narrow) => ({
      key: `studio-brief-${key}${narrow ? '-phone' : ''}`,
      title: `${title}${narrow ? ' · phone' : ''}`,
      group: 'Workbench studio',
      surface: 'admin' as const,
      view: 'StudioLoop' as const,
      ...(narrow ? { frame: 'phone' as const } : {}),
      props: {
        moment: 'brief' as const,
        sample,
        brief: { notThis, ...(reading ? { reading } : {}) },
      },
    })),
);
