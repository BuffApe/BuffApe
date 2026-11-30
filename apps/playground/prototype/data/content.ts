/**
 * Synthetic tips for the Content scenes, in English and Spanish: made up, never copied from real
 * people. The Spanish welcome is outdated (its English source published version 2 after it was
 * translated); the Spanish pin tip is up to date.
 */
import type {
  ContentItemDetail,
  ContentItemRow,
  ContentVersionRow,
} from '@buffcore/contracts/content';

const id = (n: number) => `01928c6e-3000-7000-8000-${String(n).padStart(12, '0')}`;

/** The operators who made the versions, and their names. */
export const ANA = id(1);
export const LUIS = id(2);
export const names = { [ANA]: 'Ana Rivera', [LUIS]: 'Luis Ortega' };

/** The tip kind as the playground's console names it, and its languages. */
export const kinds = { tip: { label: 'playground.content.tip' } };
export const locales = ['en', 'es'];

/** The sets, by ID (their details are in `content-sets.ts`). */
export const SET = {
  welcome: id(101),
  welcomeEs: id(102),
  september: id(103),
  pinEs: id(104),
  search: id(105),
  weekly: id(106),
  october: id(107),
};

const ITEM = {
  welcome: id(201),
  welcomeEs: id(202),
  pin: id(203),
  pinEs: id(204),
  share: id(205),
  weekly: id(206),
  search: id(207),
  backup: id(208),
};

export const V = {
  welcome1: id(301),
  welcome2: id(302),
  welcome3: id(303),
  welcomeEs1: id(304),
  pin1: id(305),
  pin2: id(306),
  pinEs1: id(307),
  share1: id(308),
  weekly1: id(309),
  search1: id(310),
  search2: id(311),
  backup1: id(312),
};

/** What each version says. */
export const content: Record<string, { text: string }> = {
  [V.welcome1]: { text: 'Welcome! Write your first note below.' },
  [V.welcome2]: { text: 'Welcome! Write a note and we suggest a title for it.' },
  [V.welcome3]: { text: 'Welcome back! Write a note; we suggest a short title.' },
  [V.welcomeEs1]: { text: '¡Te damos la bienvenida! Escribe tu primera nota abajo.' },
  [V.pin1]: { text: 'Keep the notes you use most at the top of the list.' },
  [V.pin2]: { text: 'Pin a note to keep it at the top of your list.' },
  [V.pinEs1]: { text: 'Deja arriba de la lista las notas que más usas.' },
  [V.share1]: { text: 'Share a note with someone in your household.' },
  [V.weekly1]: {
    text: 'Every Sunday, read last week’s notes and clear the ones you’re done with.',
  },
  [V.search1]: { text: 'Search finds a note by any word in it.' },
  [V.search2]: { text: 'Search finds a note by any word in its title or text.' },
  [V.backup1]: { text: 'Your notes are saved to your account, so they follow you to a new phone.' },
};

type Row = ContentVersionRow;
const version = (
  vid: string,
  itemId: string,
  versionNo: number,
  state: Row['state'],
  more: Partial<Row> & { createdAt: string },
): Row => ({
  id: vid,
  itemId,
  versionNo,
  state,
  setId: null,
  sourceVersionId: null,
  editedByHand: false,
  checks: {},
  runId: null,
  qa: null,
  createdBy: ANA,
  publishedAt: null,
  ...more,
});

/** The English welcome: version 3 is a draft, 2 is live, 1 came before. */
export const welcome: ContentItemDetail = {
  id: ITEM.welcome,
  kind: 'tip',
  key: 'welcome',
  locale: 'en',
  sourceItemId: null,
  liveVersionId: V.welcome2,
  draftVersionId: V.welcome3,
  versions: [
    version(V.welcome3, ITEM.welcome, 3, 'draft', {
      setId: SET.october,
      editedByHand: true,
      createdBy: LUIS,
      createdAt: '2026-10-08T15:20:00.000Z',
    }),
    version(V.welcome2, ITEM.welcome, 2, 'published', {
      setId: SET.september,
      createdAt: '2026-09-10T09:00:00.000Z',
      publishedAt: '2026-09-14T10:30:00.000Z',
    }),
    version(V.welcome1, ITEM.welcome, 1, 'previous', {
      setId: SET.welcome,
      createdAt: '2026-08-01T11:00:00.000Z',
      publishedAt: '2026-08-03T09:15:00.000Z',
    }),
  ],
};

/** The Spanish welcome, translated from English version 1: outdated now. */
export const welcomeEs: ContentItemDetail = {
  id: ITEM.welcomeEs,
  kind: 'tip',
  key: 'welcome',
  locale: 'es',
  sourceItemId: ITEM.welcome,
  liveVersionId: V.welcomeEs1,
  draftVersionId: null,
  versions: [
    version(V.welcomeEs1, ITEM.welcomeEs, 1, 'published', {
      setId: SET.welcomeEs,
      sourceVersionId: V.welcome1,
      editedByHand: true,
      createdBy: LUIS,
      createdAt: '2026-08-05T14:00:00.000Z',
      publishedAt: '2026-08-10T08:45:00.000Z',
    }),
  ],
};

/** The share tip: live in English only, so a language can be added. */
export const share: ContentItemDetail = {
  id: ITEM.share,
  kind: 'tip',
  key: 'share',
  locale: 'en',
  sourceItemId: null,
  liveVersionId: V.share1,
  draftVersionId: null,
  versions: [
    version(V.share1, ITEM.share, 1, 'published', {
      setId: SET.september,
      createdAt: '2026-09-11T16:40:00.000Z',
      publishedAt: '2026-09-14T10:30:00.000Z',
    }),
  ],
};

const row = (
  item: Omit<ContentItemRow, 'outdated' | 'sourceItemId'> & Partial<ContentItemRow>,
): ContentItemRow => ({ sourceItemId: null, outdated: false, ...item });
const { versions: _w, ...welcomeItem } = welcome;
const { versions: _e, ...welcomeEsItem } = welcomeEs;
const { versions: _s, ...shareItem } = share;

/** Every item, newest first, as the items list shows them. */
export const items: ContentItemRow[] = [
  row({
    id: ITEM.backup,
    kind: 'tip',
    key: 'backup',
    locale: 'en',
    liveVersionId: null,
    draftVersionId: V.backup1,
  }),
  row({
    id: ITEM.search,
    kind: 'tip',
    key: 'search',
    locale: 'en',
    liveVersionId: null,
    draftVersionId: V.search2,
  }),
  row({
    id: ITEM.weekly,
    kind: 'tip',
    key: 'weekly-review',
    locale: 'en',
    liveVersionId: null,
    draftVersionId: V.weekly1,
  }),
  row(shareItem),
  row({
    id: ITEM.pinEs,
    kind: 'tip',
    key: 'pin-notes',
    locale: 'es',
    sourceItemId: ITEM.pin,
    liveVersionId: V.pinEs1,
    draftVersionId: null,
  }),
  row({
    id: ITEM.pin,
    kind: 'tip',
    key: 'pin-notes',
    locale: 'en',
    liveVersionId: V.pin1,
    draftVersionId: V.pin2,
  }),
  row({ ...welcomeEsItem, outdated: true }),
  row(welcomeItem),
];

/** The welcome tip in each language. */
export const welcomeLanguages = items.filter((i) => i.key === 'welcome');
