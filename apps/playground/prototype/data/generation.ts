/**
 * Synthetic generation runs for the Content › Runs, QA report and provenance scenes: made up. The
 * November run wrote six tips: four passed (two after regenerating), one was flagged after three
 * tries, and one waits while it regenerates with a reviewer's note in the "sent back" scene. Set
 * review and provenance are in `generation-review.ts`.
 */
import type {
  ItemQa,
  RunDetail,
  RunItem,
  RunKind,
  RunRow,
} from '../../admin/src/prototype/views.ts';
import { ANA, LUIS } from './content.ts';

export const id = (n: number) => `01928c6e-4000-7000-8000-${String(n).padStart(12, '0')}`;

export const runKinds: RunKind[] = [{ kind: 'tip', purpose: 'content.generate.tip' }];

export const NOVEMBER_SET = id(1);
export const NOVEMBER_RUN = id(2);
const RUNNING_RUN = id(3);

const ok = [{ code: 'length' }, { code: 'no_links' }];
const qa = (more: Partial<ItemQa> & Pick<ItemQa, 'result' | 'costMicro'>): ItemQa => ({
  attempts: 1,
  checks: ok,
  reasons: [],
  ...more,
});

/** The November run's six tips, by key, with what each says. */
export const tips: { key: string; text: string; qa: ItemQa }[] = [
  {
    key: 'quick-capture',
    text: 'Start typing the moment the app opens: the note box is already waiting.',
    qa: qa({ result: 'passed', costMicro: 5_840 }),
  },
  {
    key: 'title-suggest',
    text: 'Leave the title empty and we suggest one from your note.',
    qa: qa({
      result: 'regenerated',
      attempts: 2,
      costMicro: 11_320,
      reasons: [{ attempt: 1, text: 'length: 214 characters; a tip has at most 160.' }],
    }),
  },
  {
    key: 'pin-favorites',
    text: 'Pin the notes you open every day so they stay at the top.',
    qa: qa({ result: 'passed', costMicro: 5_610 }),
  },
  {
    key: 'offline-notes',
    text: 'No signal? Keep writing. Your notes sync to every device even without a connection.',
    qa: qa({
      result: 'flagged',
      attempts: 3,
      costMicro: 17_950,
      checks: [{ code: 'length' }, { code: 'no_links' }],
      reasons: [
        {
          attempt: 1,
          text: 'AI QA: says notes sync without a connection. The app keeps them on the phone and syncs once it is back online.',
        },
        { attempt: 2, text: 'no_links: links to https://example.test/help/offline.' },
        { attempt: 3, text: 'AI QA: still says notes sync to every device while offline.' },
      ],
    }),
  },
  {
    key: 'search-words',
    text: 'Search finds any word in a note’s title or text.',
    qa: qa({ result: 'passed', costMicro: 5_470 }),
  },
  {
    key: 'weekly-tidy',
    text: 'Once a week, archive the notes you are done with.',
    qa: qa({
      result: 'regenerated',
      attempts: 3,
      costMicro: 16_880,
      reasons: [
        { attempt: 1, text: 'AI QA: tells people to delete notes; the app archives them.' },
        { attempt: 2, text: 'AI QA: names a menu the app does not have.' },
      ],
    }),
  },
];

export const items: RunItem[] = tips.map((tip, i) => ({
  itemId: id(100 + i),
  key: tip.key,
  qa: tip.qa,
}));
export const total = (list: readonly RunItem[]) => list.reduce((sum, i) => sum + i.qa.costMicro, 0);

const novemberRow: RunRow = {
  id: NOVEMBER_RUN,
  displayId: 'GR-7K2M4P',
  kind: 'tip',
  purpose: 'content.generate.tip',
  setTitle: 'Tips · November',
  status: 'done',
  itemCount: 6,
  flaggedCount: 1,
  costMicro: total(items),
  startedBy: ANA,
  startedAt: '2026-10-11T09:12:00.000Z',
};

/** Runs in every status, newest first. */
export const runs: RunRow[] = [
  {
    ...novemberRow,
    id: id(4),
    displayId: 'GR-9M4P6R',
    setTitle: 'Tips · first week',
    status: 'queued',
    itemCount: 0,
    flaggedCount: 0,
    costMicro: 0,
    startedAt: '2026-10-12T08:40:00.000Z',
  },
  {
    ...novemberRow,
    id: RUNNING_RUN,
    displayId: 'GR-8L3N5Q',
    setTitle: 'Tips · sharing',
    status: 'running',
    itemCount: 4,
    flaggedCount: 0,
    costMicro: 14_210,
    startedBy: LUIS,
    startedAt: '2026-10-12T08:31:00.000Z',
  },
  novemberRow,
  {
    ...novemberRow,
    id: id(5),
    displayId: 'GR-6J1L3N',
    setTitle: 'Tips · settings',
    status: 'cancelled',
    itemCount: 2,
    flaggedCount: 0,
    costMicro: 8_930,
    startedAt: '2026-10-09T16:05:00.000Z',
  },
  {
    ...novemberRow,
    id: id(6),
    displayId: 'GR-5H9K2M',
    setTitle: 'Tips · reminders',
    status: 'failed',
    itemCount: 0,
    flaggedCount: 0,
    costMicro: 0,
    startedBy: LUIS,
    startedAt: '2026-10-08T11:20:00.000Z',
  },
];

const input = { topic: 'getting more from notes', count: 6, tone: 'friendly, one line' };

/** The November run, done: its set waits in review. */
export const novemberRun: RunDetail = {
  ...novemberRow,
  setId: NOVEMBER_SET,
  setState: 'in_review',
  input,
  estimateMicro: 52_000,
  endedAt: '2026-10-11T09:16:40.000Z',
  error: null,
  items,
};

/** A run still working: two items through, one regenerating, one not started. */
export const runningRun: RunDetail = {
  ...novemberRun,
  ...runs[1],
  setId: id(7),
  setState: 'qa',
  input: { topic: 'sharing notes with a household', count: 4, tone: 'friendly, one line' },
  estimateMicro: 31_000,
  endedAt: null,
  items: [
    { itemId: id(110), key: 'share-household', qa: qa({ result: 'passed', costMicro: 5_220 }) },
    { itemId: id(111), key: 'share-link', qa: qa({ result: 'passed', costMicro: 5_390 }) },
    {
      itemId: id(112),
      key: 'share-stop',
      qa: qa({
        result: 'working',
        attempts: 2,
        costMicro: 3_600,
        reasons: [{ attempt: 1, text: 'length: 188 characters; a tip has at most 160.' }],
      }),
    },
    {
      itemId: id(113),
      key: 'share-edit',
      qa: qa({ result: 'working', checks: [], costMicro: 0 }),
    },
  ],
};

/** The failed run: every candidate was resting. */
export const failedRun: RunDetail = {
  ...novemberRun,
  ...runs[4],
  setId: id(8),
  setState: 'drafting',
  input: { topic: 'reminders', count: 5, tone: 'friendly, one line' },
  estimateMicro: null,
  endedAt: '2026-10-08T11:20:04.000Z',
  error: 'rate_limited: every candidate for content.generate.tip is resting',
  items: [],
};

/** Starting a run: the form filled in, with its estimate. */
export const runStart = {
  kind: 'tip',
  title: 'Tips · December',
  input: JSON.stringify(
    { topic: 'the end of the year', count: 6, tone: 'warm, one line' },
    null,
    2,
  ),
};
export const estimate = { costMicro: 48_000, seconds: 240, calls: 20 };
