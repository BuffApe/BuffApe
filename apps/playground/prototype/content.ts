// BuffCore's Content screens (v0.2 S11) as scenes and flows, with the synthetic tips in
// `data/content.ts` and `data/content-sets.ts`. Added to the playground's prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  content,
  items,
  kinds,
  locales,
  names,
  share,
  V,
  welcome,
  welcomeEs,
  welcomeLanguages,
} from './data/content.ts';
import {
  emptyDetail,
  freeDrafts,
  octoberDetail,
  searchDetail,
  septemberDetail,
  setLinks,
  sets,
  weeklyDetail,
  welcomeDraftJson,
} from './data/content-sets.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const list = {
  items,
  kinds,
  locales,
  kind: '',
  locale: '',
  query: '',
  onKind: tap,
  onLocale: tap,
  onSearch: tap,
  onOpen: tap,
};

const item = {
  kinds,
  sets: setLinks,
  languages: welcomeLanguages,
  newLanguages: [],
  names,
  onBack: tap,
  onEdit: tap,
  onCompare: tap,
  onVersion: tap,
  onOpenItem: tap,
  onAddLanguage: tap,
};

const edit = {
  item: welcome,
  kinds,
  from: { versionNo: 3, state: 'draft' as const },
  text: welcomeDraftJson,
  onText: tap,
  onSave: tap,
  onCancel: tap,
};

const setList = {
  sets,
  kinds,
  show: 'all' as const,
  onShow: tap,
  kind: '',
  onKind: tap,
  onOpen: tap,
  onNew: tap,
};

const set = {
  kinds,
  names,
  onBack: tap,
  onOpenItem: tap,
  onAddDrafts: tap,
  onRemove: tap,
  onSubmit: tap,
  onRollBack: tap,
  onOpenReview: tap,
};

export const contentScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'content-items',
    title: 'Content · items',
    surface: 'admin',
    view: 'ContentItemsView',
    props: list,
  },
  {
    key: 'content-item',
    title: 'Content · an item: draft, languages, history',
    surface: 'admin',
    view: 'ContentItemView',
    props: { ...item, item: welcome, content: content[V.welcome3] },
  },
  {
    key: 'content-item-outdated',
    title: 'Content · an outdated translation',
    surface: 'admin',
    view: 'ContentItemView',
    props: { ...item, item: welcomeEs, content: content[V.welcomeEs1] },
  },
  {
    key: 'content-item-add-language',
    title: 'Content · add a language',
    surface: 'admin',
    view: 'ContentItemAddingLanguage',
    props: {
      ...item,
      item: share,
      content: content[V.share1],
      languages: items.filter((i) => i.key === 'share'),
      newLanguages: ['es'],
      sheet: { item: share, languages: ['es'], onCancel: tap, onSubmit: tap },
    },
  },
  {
    key: 'content-compare',
    title: 'Content · compare two versions',
    surface: 'admin',
    view: 'ContentCompareView',
    props: {
      item: welcome,
      kinds,
      start: { versionId: V.welcome2, content: content[V.welcome2] },
      end: { versionId: V.welcome3, content: content[V.welcome3] },
      onStart: tap,
      onEnd: tap,
      onBack: tap,
    },
  },
  {
    key: 'content-edit',
    title: 'Content · edit a draft',
    surface: 'admin',
    view: 'ContentEditView',
    props: edit,
  },
  {
    key: 'content-edit-refused',
    title: 'Content · edit a draft, refused',
    surface: 'admin',
    view: 'ContentEditView',
    props: {
      ...edit,
      text: JSON.stringify({ text: '' }, null, 2),
      problem: {
        message: 'Some fields need changes.',
        issues: [{ path: 'body/content/text', message: 'Too short: at least 1 character' }],
      },
    },
  },
  {
    key: 'content-sets',
    title: 'Content · sets',
    surface: 'admin',
    view: 'ContentSetsView',
    props: setList,
  },
  {
    key: 'content-sets-new',
    title: 'Content · new set',
    surface: 'admin',
    view: 'ContentSetsAddingSet',
    props: { ...setList, sheet: { kinds, locales, onCancel: tap, onSubmit: tap } },
  },
  {
    key: 'content-set-add-drafts',
    title: 'Content · a new set: add drafts',
    surface: 'admin',
    view: 'ContentSetAddingDrafts',
    props: {
      ...set,
      set: emptyDetail,
      sheet: { title: emptyDetail.title, drafts: freeDrafts, kinds, onCancel: tap, onSubmit: tap },
    },
  },
  {
    key: 'content-set-drafting',
    title: 'Content · a set being drafted (sent back once)',
    surface: 'admin',
    view: 'ContentSetView',
    props: { ...set, set: octoberDetail },
  },
  {
    key: 'content-set-submit',
    title: 'Content · submit a set for review',
    surface: 'admin',
    view: 'ContentSetAsking',
    props: { ...set, set: octoberDetail, ask: 'submit' },
  },
  {
    key: 'content-set-in-review',
    title: 'Content · a set in review',
    surface: 'admin',
    view: 'ContentSetView',
    props: { ...set, set: weeklyDetail },
  },
  {
    key: 'content-set-live',
    title: 'Content · a live set',
    surface: 'admin',
    view: 'ContentSetView',
    props: { ...set, set: septemberDetail },
  },
  {
    key: 'content-set-roll-back',
    title: 'Content · roll back a set',
    surface: 'admin',
    view: 'ContentSetAsking',
    props: { ...set, set: septemberDetail, ask: 'rollBack' },
  },
  {
    key: 'content-set-rolled-back',
    title: 'Content · a rolled-back set',
    surface: 'admin',
    view: 'ContentSetView',
    props: { ...set, set: searchDetail },
  },
];

export const contentFlows: Flow[] = [
  {
    key: 'content-change-a-tip',
    title: 'Change a tip and send it for review',
    steps: [
      {
        scene: 'content-items',
        caption: 'Every tip in every language; outdated translations are marked.',
      },
      {
        scene: 'content-item',
        caption: 'The welcome tip: its draft, its languages and its history.',
      },
      { scene: 'content-compare', caption: 'The draft beside what is live.' },
      { scene: 'content-edit', caption: 'Edit the draft as JSON; the server checks it on save.' },
      { scene: 'content-sets-new', caption: 'Start a set for this month’s tips.' },
      { scene: 'content-set-add-drafts', caption: 'Add the drafts that are in no set yet.' },
      { scene: 'content-set-drafting', caption: 'The set with its drafts, ready to submit.' },
      {
        scene: 'content-set-submit',
        caption: 'Submitting says what happens: a review opens in the Inbox.',
      },
      { scene: 'content-set-in-review', caption: 'Waiting for review; its drafts can’t change.' },
    ],
  },
  {
    key: 'content-roll-back',
    title: 'Roll back a live set',
    steps: [
      { scene: 'content-sets', caption: 'Sets in every state.' },
      { scene: 'content-set-live', caption: 'A set whose versions are all still live.' },
      { scene: 'content-set-roll-back', caption: 'The same words as rolling back from the Inbox.' },
      { scene: 'content-set-rolled-back', caption: 'Nothing from the set is live now.' },
    ],
  },
];
