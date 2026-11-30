// BuffCore's generation screens (v0.4 P2) as scenes and flows: Content › Runs, starting a run with
// its estimate, a run's items, cancelling, set review with the QA report, and provenance. The
// synthetic runs are in `data/generation.ts`, set review and provenance in
// `data/generation-review.ts`. Added to the playground's prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { content, kinds, names, share, V } from './data/content.ts';
import { setLinks } from './data/content-sets.ts';
import {
  estimate,
  failedRun,
  novemberRun,
  runKinds,
  runningRun,
  runStart,
  runs,
} from './data/generation.ts';
import {
  novemberLink,
  novemberSet,
  offlineContent,
  offlineItem,
  offlineLanguages,
  offlineProvenance,
  report,
  reviewItem,
  reviewVersions,
  sentBackVersions,
  shareProvenance,
} from './data/generation-review.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const runsPage = { runs, kinds, names, onOpen: tap, onStart: tap };
const runPage = {
  kinds,
  names,
  onBack: tap,
  onOpenItem: tap,
  onOpenSet: tap,
  onOpenReview: tap,
  onCancel: tap,
};
const sheet = {
  runKinds,
  kinds,
  value: runStart,
  onChange: tap,
  onCancel: tap,
  onSubmit: tap,
};
const review = {
  item: reviewItem,
  set: novemberSet,
  versions: reviewVersions,
  kinds,
  meId: '01928c6e-3000-7000-8000-000000000001',
  names,
  report,
  onBack: tap,
  onAssign: tap,
  onRemove: tap,
  onSendBack: tap,
  onSendBackItem: tap,
  onOpenRun: tap,
  onPublish: tap,
  onRollBack: tap,
};
const item = {
  item: offlineItem,
  kinds,
  content: offlineContent,
  sets: novemberLink,
  languages: offlineLanguages,
  newLanguages: [],
  names,
  onBack: tap,
  onEdit: tap,
  onCompare: tap,
  onVersion: tap,
  onOpenItem: tap,
  onAddLanguage: tap,
  onProvenance: tap,
};

export const generationScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'runs',
    title: 'Runs · every status',
    surface: 'admin',
    view: 'RunsView',
    props: runsPage,
  },
  {
    key: 'runs-empty',
    title: 'Runs · none yet',
    surface: 'admin',
    view: 'RunsView',
    props: { ...runsPage, runs: [] },
  },
  {
    key: 'runs-start',
    title: 'Runs · start a run, with its estimate',
    surface: 'admin',
    view: 'RunsStarting',
    props: { ...runsPage, sheet: { ...sheet, estimate } },
  },
  {
    key: 'runs-start-no-estimate',
    title: 'Runs · start a run, no estimate yet',
    surface: 'admin',
    view: 'RunsStarting',
    props: { ...runsPage, sheet: { ...sheet, estimate: null } },
  },
  {
    key: 'runs-start-refused',
    title: 'Runs · start a run, input refused',
    surface: 'admin',
    view: 'RunsStarting',
    props: {
      ...runsPage,
      sheet: {
        ...sheet,
        value: { ...runStart, input: '{ "topic": "the end of the year" }' },
        estimate,
        problem: {
          message: 'Some fields need changes.',
          issues: [{ path: 'count', message: 'Required' }],
        },
      },
    },
  },
  {
    key: 'run-working',
    title: 'Run · working',
    surface: 'admin',
    view: 'RunView',
    props: { ...runPage, run: runningRun },
  },
  {
    key: 'run-cancel',
    title: 'Run · cancelling asks first',
    surface: 'admin',
    view: 'RunAskingCancel',
    props: { ...runPage, run: runningRun },
  },
  {
    key: 'run-done',
    title: 'Run · done: items with checks, QA and cost',
    surface: 'admin',
    view: 'RunView',
    props: { ...runPage, run: novemberRun },
  },
  {
    key: 'run-failed',
    title: 'Run · failed',
    surface: 'admin',
    view: 'RunView',
    props: { ...runPage, run: failedRun },
  },
  {
    key: 'qa-review',
    title: 'Set review · QA report, one item flagged',
    surface: 'admin',
    view: 'SetReviewView',
    props: review,
  },
  {
    key: 'qa-send-back-item',
    title: 'Set review · send one item back',
    surface: 'admin',
    view: 'SetReviewSendingBackItem',
    props: { ...review, sendBack: 'weekly-tidy' },
  },
  {
    key: 'qa-regenerating',
    title: 'Set review · one item regenerating',
    surface: 'admin',
    view: 'SetReviewView',
    props: { ...review, versions: sentBackVersions },
  },
  {
    key: 'qa-approve-flagged',
    title: 'Set review · approve with a flagged item',
    surface: 'admin',
    view: 'SetReviewApproving',
    props: review,
  },
  {
    key: 'provenance',
    title: 'Provenance · a generated tip, approved flagged',
    surface: 'admin',
    view: 'ContentItemProvenance',
    props: {
      ...item,
      sheet: { provenance: offlineProvenance, names, onOpenRun: tap, onClose: tap },
    },
  },
  {
    key: 'provenance-by-hand',
    title: 'Provenance · a tip a person wrote',
    surface: 'admin',
    view: 'ContentItemProvenance',
    props: {
      ...item,
      item: share,
      content: content[V.share1],
      sets: setLinks,
      languages: [],
      sheet: { provenance: shareProvenance, names, onOpenRun: tap, onClose: tap },
    },
  },
];

export const generationFlows: Flow[] = [
  {
    key: 'generate-a-set',
    title: 'Generate a set of tips and approve it',
    steps: [
      { scene: 'runs', caption: 'Every run, with its status, items and cost.' },
      {
        scene: 'runs-start',
        caption: 'Start a run: what to generate, the new set, its input, and the estimate.',
      },
      { scene: 'run-working', caption: 'Items go through code checks and AI QA as they come.' },
      {
        scene: 'run-done',
        caption:
          'Done: two items regenerated, one flagged after three tries; the set is in review.',
      },
      {
        scene: 'qa-review',
        caption: 'The QA report on top; each item shows its tries, checks and reasons.',
      },
      { scene: 'qa-send-back-item', caption: 'Send one item back with a note.' },
      {
        scene: 'qa-regenerating',
        caption: 'It regenerates; the set waits, the review stays open.',
      },
      {
        scene: 'qa-approve-flagged',
        caption: 'Approving names the flagged item; the choice is recorded.',
      },
      { scene: 'provenance', caption: 'From the live tip, one click shows where it came from.' },
    ],
  },
  {
    key: 'cancel-a-run',
    title: 'Cancel a run',
    steps: [
      { scene: 'run-working', caption: 'A run still working.' },
      { scene: 'run-cancel', caption: 'Cancelling says what stops, what stays and what it cost.' },
    ],
  },
];
