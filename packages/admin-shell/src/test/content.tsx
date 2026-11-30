// Test data for the Content views: a tip in English with a draft, its outdated Spanish variant,
// and sets in each state.
import type {
  ContentItemDetail,
  ContentItemRow,
  ContentSet,
  ContentSetDetail,
} from '@buffcore/contracts/content';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { adminCatalog } from '../i18n/index.ts';
import type { SetLink } from '../screens/content/types.ts';
import { owner } from './helpers.tsx';

/** Render in the console's translator, plus a product catalog that names the `tip` kind. */
export function renderIn(ui: ReactElement, locale = 'en') {
  const translator = createI18n({
    catalogs: [adminCatalog, { en: { 'tips.kind': 'Tip' }, es: { 'tips.kind': 'Consejo' } }],
    pseudo: true,
    locale,
  });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
}

export const noop = () => undefined;

const uuid = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const ME = owner.user.id;
export const names = { [ME]: 'Olivia Owner' };
export const kinds = { tip: { label: 'tips.kind' } };

export const SET_ID = uuid(500);
export const OLD_SET = uuid(501);
export const EN = uuid(601);
export const ES = uuid(602);
export const V1 = uuid(701);
export const V2 = uuid(702);
export const V3 = uuid(703);
export const ES1 = uuid(704);

const base = {
  setId: null,
  sourceVersionId: null,
  editedByHand: false,
  createdBy: ME,
  publishedAt: null,
  checks: {},
  runId: null,
  qa: null,
} as const;

export const item: ContentItemDetail = {
  id: EN,
  kind: 'tip',
  key: 'welcome',
  locale: 'en',
  sourceItemId: null,
  liveVersionId: V2,
  draftVersionId: V3,
  versions: [
    {
      ...base,
      id: V3,
      itemId: EN,
      versionNo: 3,
      state: 'draft',
      setId: SET_ID,
      editedByHand: true,
      createdAt: '2026-10-08T15:00:00.000Z',
    },
    {
      ...base,
      id: V2,
      itemId: EN,
      versionNo: 2,
      state: 'published',
      setId: OLD_SET,
      createdAt: '2026-09-10T09:00:00.000Z',
      publishedAt: '2026-09-14T10:00:00.000Z',
    },
    {
      ...base,
      id: V1,
      itemId: EN,
      versionNo: 1,
      state: 'previous',
      createdAt: '2026-08-01T09:00:00.000Z',
      publishedAt: '2026-08-03T10:00:00.000Z',
    },
  ],
};

/** The Spanish variant, made from version 1: outdated, with nothing but what is live. */
export const variant: ContentItemDetail = {
  id: ES,
  kind: 'tip',
  key: 'welcome',
  locale: 'es',
  sourceItemId: EN,
  liveVersionId: ES1,
  draftVersionId: null,
  versions: [
    {
      ...base,
      id: ES1,
      itemId: ES,
      versionNo: 1,
      state: 'published',
      sourceVersionId: V1,
      createdAt: '2026-08-05T09:00:00.000Z',
      publishedAt: '2026-08-10T10:00:00.000Z',
    },
  ],
};

const toRow = ({ versions: _versions, ...rest }: ContentItemDetail, outdated = false) => ({
  ...rest,
  outdated,
});

export const rows: ContentItemRow[] = [toRow(variant, true), toRow(item)];

export const october: SetLink = {
  id: SET_ID,
  displayId: 'CS-0100',
  title: 'Tips · October',
  state: 'drafting',
};
export const sets: Record<string, SetLink> = {
  [SET_ID]: october,
  [OLD_SET]: { id: OLD_SET, displayId: 'CS-0050', title: 'Tips · September', state: 'published' },
};

const setBase: ContentSet = {
  id: SET_ID,
  displayId: 'CS-0100',
  kind: 'tip',
  title: 'Tips · October',
  locale: null,
  state: 'drafting',
  note: null,
  approvedBy: null,
  approvedAt: null,
  publishedAt: null,
  createdBy: ME,
  createdAt: '2026-10-06T09:00:00.000Z',
};

/** A set being drafted: the new welcome (replacing what is live) and a first daily tip. */
export const drafting: ContentSetDetail = {
  ...setBase,
  versions: [
    {
      ...base,
      id: uuid(801),
      itemId: uuid(802),
      versionNo: 1,
      state: 'draft',
      setId: SET_ID,
      createdAt: '2026-10-07T09:00:00.000Z',
      kind: 'tip',
      key: 'daily',
      locale: 'en',
      liveVersionId: null,
    },
    {
      ...base,
      id: V3,
      itemId: EN,
      versionNo: 3,
      state: 'draft',
      setId: SET_ID,
      editedByHand: true,
      createdAt: '2026-10-08T15:00:00.000Z',
      kind: 'tip',
      key: 'welcome',
      locale: 'en',
      liveVersionId: V2,
    },
  ],
};

/** The same set, published: its versions are the live ones. */
export const live: ContentSetDetail = {
  ...drafting,
  state: 'published',
  approvedBy: ME,
  approvedAt: '2026-10-09T09:00:00.000Z',
  publishedAt: '2026-10-09T09:00:00.000Z',
  versions: drafting.versions.map((v) => ({ ...v, state: 'published', liveVersionId: v.id })),
};

export const setRows = [
  { ...setBase, versionCount: 2 },
  {
    ...setBase,
    id: OLD_SET,
    displayId: 'CS-0050',
    title: 'Tips · Spanish',
    locale: 'es',
    state: 'in_review' as const,
    versionCount: 1,
  },
];

export const drafts = [
  { versionId: uuid(901), kind: 'tip', key: 'pin', locale: 'en', versionNo: 2, editedByHand: true },
  {
    versionId: uuid(902),
    kind: 'tip',
    key: 'search',
    locale: 'es',
    versionNo: 1,
    editedByHand: false,
  },
];
