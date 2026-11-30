// Test data for the generation screens, as the generation routes answer: a run that wrote three
// tips (one passed, one regenerated, one flagged), the same run still working and cancelled, and
// a version's provenance. Made up.
import type {
  GenerationRun,
  GenerationRunItem,
  GenerationRunRow,
  Provenance,
  QaReport,
} from '@buffcore/contracts/generation';
import { owner } from './helpers.tsx';

const uuid = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const ME = owner.user.id;
export const RUN_ID = uuid(900);
export const RUN_SET = uuid(901);
export const GEN = '/v1/admin/generation';

const ok = { length: null, no_links: null };

export const runItems: GenerationRunItem[] = [
  {
    itemId: uuid(910),
    versionId: uuid(920),
    key: 'pin-favorites',
    locale: 'en',
    checks: ok,
    qa: { passed: true, attempts: 1, reasons: [] },
    result: 'passed',
    costMicroUsd: 5_610,
    note: null,
    movedTo: null,
  },
  {
    itemId: uuid(911),
    versionId: uuid(921),
    key: 'title-suggest',
    locale: 'en',
    checks: ok,
    qa: {
      passed: true,
      attempts: 2,
      reasons: [{ attempt: 1, check: 'length', text: '214 characters; a tip has at most 160.' }],
    },
    result: 'regenerated',
    costMicroUsd: 11_320,
    note: null,
    movedTo: null,
  },
  {
    itemId: uuid(912),
    versionId: uuid(922),
    key: 'offline-notes',
    locale: 'en',
    checks: { length: null, no_links: 'links to a help page' },
    qa: {
      passed: false,
      attempts: 3,
      reasons: [
        { attempt: 1, check: null, text: 'says notes sync without a connection.' },
        { attempt: 2, check: 'no_links', text: 'links to a help page.' },
        { attempt: 3, check: null, text: 'still says notes sync offline.' },
      ],
    },
    result: 'flagged',
    costMicroUsd: 17_950,
    note: null,
    movedTo: null,
  },
];

export const runRow: GenerationRunRow = {
  id: RUN_ID,
  displayId: 'GR-7K2M4P',
  kind: 'tip',
  purpose: 'content.generate.tip',
  setId: RUN_SET,
  setTitle: 'Tips · November',
  setState: 'in_review',
  status: 'done',
  itemCount: 3,
  flaggedCount: 1,
  costMicroUsd: 52_340,
  startedBy: ME,
  startedAt: '2026-10-11T09:12:00.000Z',
  endedAt: '2026-10-11T09:16:40.000Z',
};

export const doneRun: GenerationRun = {
  ...runRow,
  input: { topic: 'getting more from notes', count: 3 },
  estimateMicroUsd: 48_000,
  error: null,
  redo: null,
  items: runItems,
};

/** The same run while it works: one item through, one on its first try (no QA yet). */
export const workingRun: GenerationRun = {
  ...doneRun,
  status: 'running',
  endedAt: null,
  itemCount: 2,
  flaggedCount: 0,
  costMicroUsd: 9_000,
  items: [
    runItems[0] as GenerationRunItem,
    {
      ...(runItems[1] as GenerationRunItem),
      checks: {},
      qa: null,
      result: 'working',
      costMicroUsd: 0,
    },
  ],
};

/** Cancelled before its second item was checked. */
export const cancelledRun: GenerationRun = {
  ...workingRun,
  status: 'cancelled',
  endedAt: '2026-10-11T09:13:00.000Z',
  items: [
    runItems[0] as GenerationRunItem,
    { ...(workingRun.items[1] as GenerationRunItem), result: null },
  ],
};

export const qaReport = (setId: string, versionIds: readonly string[]): QaReport => ({
  setId,
  run: { id: RUN_ID, displayId: runRow.displayId, status: 'done' },
  costMicroUsd: 61_200,
  // The report's items are the set's versions, with these results.
  items: versionIds.map((versionId, i) => ({
    ...(runItems[i + 1] as GenerationRunItem),
    versionId,
  })),
});

/** Where the flagged tip's version came from: generated, flagged, approved after reading why. */
export const provenance = (versionId: string, itemId: string): Provenance => ({
  versionId,
  itemId,
  kind: 'tip',
  key: 'welcome',
  locale: 'en',
  versionNo: 3,
  state: 'draft',
  createdBy: ME,
  createdAt: '2026-10-11T09:14:00.000Z',
  editedByHand: false,
  checks: (runItems[2] as GenerationRunItem).checks,
  qa: (runItems[2] as GenerationRunItem).qa,
  run: {
    id: RUN_ID,
    displayId: runRow.displayId,
    purpose: runRow.purpose,
    status: 'done',
    costMicroUsd: runRow.costMicroUsd,
    startedBy: ME,
    startedAt: runRow.startedAt,
  },
  calls: [
    {
      purpose: 'content.generate.tip',
      profileVersion: 2,
      provider: 'anthropic',
      model: 'claude-fixture',
      calls: 3,
      costMicroUsd: 30_000,
    },
    {
      purpose: 'content.qa',
      profileVersion: 1,
      provider: 'openai',
      model: 'gpt-fixture',
      calls: 3,
      costMicroUsd: 22_340,
    },
  ],
  set: { id: RUN_SET, displayId: 'CS-0042', title: 'Tips · November', state: 'published' },
  approvedBy: ME,
  approvedAt: '2026-10-11T15:02:00.000Z',
  publishedAt: '2026-10-11T15:02:00.000Z',
});
