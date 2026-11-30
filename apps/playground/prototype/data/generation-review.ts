/**
 * Synthetic set review and provenance for the generation scenes: the November run's set with its
 * QA report, the same set while one tip regenerates, and where two live tips came from. Made up.
 */
import type { ContentItemDetail, ContentSetDetail } from '@buffcore/contracts/content';
import type { InboxRow } from '@buffcore/contracts/inbox';
import type { Provenance } from '../../admin/src/prototype/views.ts';
import { ANA } from './content.ts';
import { id, items, NOVEMBER_RUN, NOVEMBER_SET, tips, total } from './generation.ts';

// Set review of the November set, with its QA report.

/** The review item in the Inbox. */
export const reviewItem: InboxRow = {
  id: id(9),
  displayId: 'IN-7K2M4P',
  kind: 'set_review',
  subject: 'Tips · November',
  priority: 'normal',
  status: 'open',
  assigneeId: ANA,
  ref: `content_set:${NOVEMBER_SET}`,
  accountId: null,
  profileId: null,
  createdAt: '2026-10-11T09:16:40.000Z',
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
};

const version = (i: number): ContentSetDetail['versions'][number] => ({
  id: id(200 + i),
  itemId: id(100 + i),
  versionNo: 1,
  state: 'draft',
  setId: NOVEMBER_SET,
  sourceVersionId: null,
  editedByHand: false,
  checks: { length: null, no_links: null },
  runId: id(900),
  qa: null,
  createdBy: ANA,
  createdAt: '2026-10-11T09:16:00.000Z',
  publishedAt: null,
  kind: 'tip',
  key: tips[i]?.key ?? '',
  locale: 'en',
  liveVersionId: null,
});

export const novemberSet: ContentSetDetail = {
  id: NOVEMBER_SET,
  displayId: 'CS-6P9R2T',
  kind: 'tip',
  title: 'Tips · November',
  locale: null,
  state: 'in_review',
  note: null,
  approvedBy: null,
  approvedAt: null,
  publishedAt: null,
  createdBy: ANA,
  createdAt: '2026-10-11T09:12:00.000Z',
  versions: tips.map((_, i) => version(i)),
};

/** Each version with its content and QA, as set review shows them. */
export const reviewVersions = tips.map((tip, i) => ({
  row: version(i),
  content: { text: tip.text },
  qa: tip.qa,
}));

/** The same, after the reviewer sent "weekly-tidy" back with a note. */
export const sentBackVersions = reviewVersions.map((v) =>
  v.row.key === 'weekly-tidy'
    ? {
        ...v,
        qa: {
          ...v.qa,
          result: 'working' as const,
          note: 'Say where Archive is: the note’s menu.',
        },
      }
    : v,
);

export const report = { runId: NOVEMBER_RUN, runDisplayId: 'GR-7K2M4P', costMicro: total(items) };

// Provenance of the flagged tip once its set was approved and published.

const PUBLISHED = '2026-10-11T15:02:00.000Z';
const offline = version(3);

/** The offline tip, live: generated, flagged, approved after reading why. */
export const offlineItem: ContentItemDetail = {
  id: offline.itemId,
  kind: 'tip',
  key: 'offline-notes',
  locale: 'en',
  sourceItemId: null,
  liveVersionId: offline.id,
  draftVersionId: null,
  versions: [{ ...offline, state: 'published', publishedAt: PUBLISHED }],
};
export const offlineContent = { text: tips[3]?.text ?? '' };
export const offlineLanguages = [
  {
    id: offline.itemId,
    kind: 'tip',
    key: 'offline-notes',
    locale: 'en',
    sourceItemId: null,
    liveVersionId: offline.id,
    draftVersionId: null,
    outdated: false,
  },
];
export const novemberLink = {
  [NOVEMBER_SET]: {
    id: NOVEMBER_SET,
    displayId: novemberSet.displayId,
    title: novemberSet.title,
    state: 'published' as const,
  },
};

export const offlineProvenance: Provenance = {
  key: 'offline-notes',
  versionNo: 1,
  createdBy: ANA,
  createdAt: offline.createdAt,
  editedByHand: false,
  run: { id: NOVEMBER_RUN, displayId: 'GR-7K2M4P' },
  profiles: [
    {
      purpose: 'content.generate.tip',
      version: 3,
      provider: 'anthropic',
      model: 'claude-sonnet-4-5-20250929',
    },
    { purpose: 'content.qa', version: 2, provider: 'openai', model: 'gpt-5-mini-2025-08-07' },
  ],
  qa: tips[3]?.qa ?? null,
  set: { title: novemberSet.title, displayId: novemberSet.displayId },
  approvedBy: ANA,
  publishedAt: PUBLISHED,
};

/** The share tip, live: a person wrote it, so there is no run, profile or QA to show. */
export const shareProvenance: Provenance = {
  key: 'share',
  versionNo: 1,
  createdBy: ANA,
  createdAt: '2026-09-11T16:40:00.000Z',
  editedByHand: false,
  run: null,
  profiles: [],
  qa: null,
  set: { title: 'Tips · September', displayId: 'CS-9S4P6M' },
  approvedBy: ANA,
  publishedAt: '2026-09-14T10:30:00.000Z',
};
