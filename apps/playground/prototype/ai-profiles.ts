// BuffCore's AI › Profiles and AI › Usage and costs screens (v0.4) as scenes and flows, with the
// synthetic profiles in `data/ai-profiles.ts`, comparisons in `data/ai-replays.ts` and spend
// in `data/ai-usage.ts`. Added to the prototype through `ai-and-switches.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  askCatalog,
  askDraft,
  askInstructionVersions,
  authoring,
  instructionVersions,
  purposes,
  titleAfterPublish,
  titleCatalog,
  titleHistory,
} from './data/ai-profiles.ts';
import { askComparison, titleComparison, titleDraftCompared } from './data/ai-replays.ts';
import { usage } from './data/ai-usage.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const history = {
  purpose: 'notes.title',
  class: authoring,
  kind: 'call',
  versions: titleHistory,
  onBack: tap,
  onDraft: tap,
  onRollBack: tap,
} as const;
const draftPage = {
  onCandidates: tap,
  onChoose: tap,
  onInstructions: tap,
  onLimits: tap,
  onCompare: tap,
  onOpenComparison: tap,
  onPublish: tap,
  onDiscard: tap,
  onBack: tap,
};
const replayPage = { onBack: tap, onPublish: tap };

export const aiProfileScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'ai-profiles',
    title: 'AI › Profiles · every purpose, two with a draft',
    surface: 'admin',
    view: 'AiProfilesView',
    props: { purposes, onOpen: tap },
  },
  {
    key: 'ai-profile-history',
    title: 'AI › Profiles · a purpose’s history, with its draft',
    surface: 'admin',
    view: 'ProfileHistoryView',
    props: history,
  },
  {
    key: 'ai-profile-draft',
    title: 'AI › Profiles · a draft: models, choice and limits; OpenAI not cleared',
    surface: 'admin',
    view: 'ProfileDraftView',
    props: {
      ...draftPage,
      draft: askDraft,
      catalog: askCatalog,
      instructionVersions: askInstructionVersions,
    },
  },
  {
    key: 'ai-profile-replay-running',
    title: 'AI › Profiles · a comparison running on the test set (personal data)',
    surface: 'admin',
    view: 'ReplayView',
    props: { ...replayPage, comparison: askComparison },
  },
  {
    key: 'ai-profile-replay',
    title: 'AI › Profiles · a replay comparison side by side',
    surface: 'admin',
    view: 'ReplayView',
    props: { ...replayPage, comparison: titleComparison },
  },
  {
    key: 'ai-profile-draft-compared',
    title: 'AI › Profiles · a compared draft, ready to publish',
    surface: 'admin',
    view: 'ProfileDraftView',
    props: { ...draftPage, draft: titleDraftCompared, catalog: titleCatalog, instructionVersions },
  },
  {
    key: 'ai-profile-publish-asking',
    title: 'AI › Profiles · publishing asks first',
    surface: 'admin',
    view: 'ProfilePublishAsking',
    props: { ...replayPage, comparison: titleComparison },
  },
  {
    key: 'ai-profile-rollback-asking',
    title: 'AI › Profiles · rolling back asks first',
    surface: 'admin',
    view: 'ProfileRollBackAsking',
    props: { ...history, versions: titleAfterPublish },
  },
  {
    key: 'ai-usage',
    title: 'AI › Usage and costs · by purpose, one at its daily cap',
    surface: 'admin',
    view: 'AiUsageView',
    props: { usage, by: 'purpose', onBy: tap },
  },
  {
    key: 'ai-usage-by-model',
    title: 'AI › Usage and costs · by model',
    surface: 'admin',
    view: 'AiUsageView',
    props: { usage, by: 'model', onBy: tap },
  },
];

export const aiProfileFlows: Flow[] = [
  {
    key: 'switch-a-profile',
    title: 'Switch a purpose to the cheapest of three models, then roll back',
    steps: [
      { scene: 'ai-profiles', caption: 'Each purpose with its models and how one is chosen.' },
      {
        scene: 'ai-profile-history',
        caption: 'notes.title’s versions, newest first; a draft is waiting.',
      },
      {
        scene: 'ai-profile-replay',
        caption:
          'The draft and version 3 answer the last 20 logged notes side by side, with checks, cost and time.',
      },
      {
        scene: 'ai-profile-draft-compared',
        caption: 'Compared, the draft can be published.',
      },
      {
        scene: 'ai-profile-publish-asking',
        caption: 'Publishing says which models new calls use, and how to undo it.',
      },
      {
        scene: 'ai-profile-rollback-asking',
        caption: 'Rolling back to version 3 asks too; version 4 stays in the history.',
      },
    ],
  },
  {
    key: 'draft-a-personal-purpose',
    title: 'Draft a profile for a purpose that carries personal data',
    steps: [
      {
        scene: 'ai-profile-draft',
        caption:
          'OpenAI isn’t cleared for the personal class, so its models show disabled, with the reason.',
      },
      {
        scene: 'ai-profile-replay-running',
        caption: 'Its comparison runs the product’s test set, never logged calls.',
      },
    ],
  },
  {
    key: 'read-ai-spend',
    title: 'Read what AI costs',
    steps: [
      {
        scene: 'ai-usage',
        caption: 'Today and this month, 30 days by day, and each purpose beside its daily cap.',
      },
      { scene: 'ai-usage-by-model', caption: 'The same month by model.' },
    ],
  },
];
