/**
 * Synthetic tip sets for the Content scenes, one or more in each state: drafting (sent back once),
 * in review, published (one still live, one replaced since) and rolled back. Made up.
 */
import type { ContentSet, ContentSetDetail } from '@buffcore/contracts/content';
import { ANA, content, LUIS, SET, share, V, welcome } from './content.ts';

const set = (
  more: Pick<ContentSet, 'id' | 'displayId' | 'title' | 'state' | 'createdAt'> &
    Partial<ContentSet>,
): ContentSet => ({
  kind: 'tip',
  locale: null,
  note: null,
  approvedBy: null,
  approvedAt: null,
  publishedAt: null,
  createdBy: ANA,
  ...more,
});

const published = (at: string) => ({ approvedBy: ANA, approvedAt: at, publishedAt: at });

const october = set({
  id: SET.october,
  displayId: 'CS-5X8T2R',
  title: 'Tips · October',
  state: 'drafting',
  note: 'Keep the welcome to one line on a phone.',
  createdBy: LUIS,
  createdAt: '2026-10-06T13:00:00.000Z',
});
const weekly = set({
  id: SET.weekly,
  displayId: 'CS-4W7S9Q',
  title: 'Weekly review tip',
  state: 'in_review',
  createdAt: '2026-10-07T10:10:00.000Z',
});
const search = set({
  id: SET.search,
  displayId: 'CS-3V6R8P',
  title: 'Search tip',
  state: 'rolled_back',
  createdAt: '2026-09-22T09:00:00.000Z',
  ...published('2026-09-25T11:00:00.000Z'),
});
const pinEs = set({
  id: SET.pinEs,
  displayId: 'CS-2T5Q7N',
  title: 'Pin tip · Spanish',
  state: 'published',
  locale: 'es',
  createdBy: LUIS,
  createdAt: '2026-09-18T15:00:00.000Z',
  ...published('2026-09-21T08:30:00.000Z'),
});
const september = set({
  id: SET.september,
  displayId: 'CS-9S4P6M',
  title: 'Tips · September',
  state: 'published',
  createdAt: '2026-09-09T08:00:00.000Z',
  ...published('2026-09-14T10:30:00.000Z'),
});
const welcomeEs = set({
  id: SET.welcomeEs,
  displayId: 'CS-8R3N5L',
  title: 'Welcome tip · Spanish',
  state: 'published',
  locale: 'es',
  createdBy: LUIS,
  createdAt: '2026-08-05T13:00:00.000Z',
  ...published('2026-08-10T08:45:00.000Z'),
});
const welcomeSet = set({
  id: SET.welcome,
  displayId: 'CS-7Q2M4K',
  title: 'Welcome tip',
  state: 'published',
  createdAt: '2026-08-01T10:00:00.000Z',
  ...published('2026-08-03T09:15:00.000Z'),
});

/** Every set, newest first, with how many versions each holds. */
export const sets = [
  { ...october, versionCount: 2 },
  { ...weekly, versionCount: 1 },
  { ...search, versionCount: 1 },
  { ...pinEs, versionCount: 1 },
  { ...september, versionCount: 3 },
  { ...welcomeEs, versionCount: 1 },
  { ...welcomeSet, versionCount: 1 },
];

/** The sets the welcome tips' versions are in, by ID. */
export const setLinks = Object.fromEntries(
  [october, september, welcomeSet, welcomeEs].map(({ id, displayId, title, state }) => [
    id,
    { id, displayId, title, state },
  ]),
);

const row = (
  vid: string,
  key: string,
  versionNo: number,
  state: 'draft' | 'published' | 'previous',
  more: Partial<ContentSetDetail['versions'][number]> & { setId: string; createdAt: string },
): ContentSetDetail['versions'][number] => ({
  id: vid,
  itemId: `${vid}-item`,
  versionNo,
  state,
  sourceVersionId: null,
  editedByHand: false,
  checks: {},
  runId: null,
  qa: null,
  createdBy: ANA,
  publishedAt: null,
  kind: 'tip',
  key,
  locale: 'en',
  liveVersionId: null,
  ...more,
});

/** October's drafts: a new welcome (replacing what is live) and a first backup tip. */
export const octoberDetail: ContentSetDetail = {
  ...october,
  versions: [
    row(V.backup1, 'backup', 1, 'draft', {
      setId: SET.october,
      createdAt: '2026-10-07T09:30:00.000Z',
    }),
    row(V.welcome3, 'welcome', 3, 'draft', {
      setId: SET.october,
      itemId: welcome.id,
      editedByHand: true,
      createdBy: LUIS,
      createdAt: '2026-10-08T15:20:00.000Z',
      liveVersionId: V.welcome2,
    }),
  ],
};

/** The same set, freshly started: no drafts yet. */
export const emptyDetail: ContentSetDetail = { ...october, note: null, versions: [] };

export const weeklyDetail: ContentSetDetail = {
  ...weekly,
  versions: [
    row(V.weekly1, 'weekly-review', 1, 'draft', {
      setId: SET.weekly,
      createdAt: '2026-10-07T10:00:00.000Z',
    }),
  ],
};

/** September is still live: every version in it is the live one. */
export const septemberDetail: ContentSetDetail = {
  ...september,
  versions: [
    row(V.pin1, 'pin-notes', 1, 'published', {
      setId: SET.september,
      publishedAt: september.publishedAt,
      liveVersionId: V.pin1,
      createdAt: '2026-09-09T08:20:00.000Z',
    }),
    row(V.share1, 'share', 1, 'published', {
      setId: SET.september,
      itemId: share.id,
      publishedAt: september.publishedAt,
      liveVersionId: V.share1,
      createdAt: '2026-09-11T16:40:00.000Z',
    }),
    row(V.welcome2, 'welcome', 2, 'published', {
      setId: SET.september,
      itemId: welcome.id,
      publishedAt: september.publishedAt,
      liveVersionId: V.welcome2,
      createdAt: '2026-09-10T09:00:00.000Z',
    }),
  ],
};

export const searchDetail: ContentSetDetail = {
  ...search,
  versions: [
    row(V.search1, 'search', 1, 'previous', {
      setId: SET.search,
      publishedAt: search.publishedAt,
      createdAt: '2026-09-22T09:10:00.000Z',
    }),
  ],
};

/** Drafts in no set yet, for "Add drafts". */
export const freeDrafts = [
  {
    versionId: V.pin2,
    kind: 'tip',
    key: 'pin-notes',
    locale: 'en',
    versionNo: 2,
    editedByHand: true,
  },
  {
    versionId: V.search2,
    kind: 'tip',
    key: 'search',
    locale: 'en',
    versionNo: 2,
    editedByHand: false,
  },
];

/** The text an operator edits: the welcome draft as JSON. */
export const welcomeDraftJson = JSON.stringify(content[V.welcome3], null, 2);
