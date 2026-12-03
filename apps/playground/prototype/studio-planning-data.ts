import type { StudioState } from '@buffcore/contracts/workbench';
import type { ChangeDetail } from '../../../packages/admin-shell/src/workbench/studio/loop/ChangeDetail.tsx';
import type { StepSave } from '../../../packages/admin-shell/src/workbench/studio/loop/SaveStep.tsx';
import type { AgentMessage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import { studioSample } from './studio-sample.ts';

export type PlanningState =
  | 'save-brief'
  | 'save-plan'
  | 'writing-brief'
  | 'writing-plan'
  | 'brief-answer'
  | 'plan-change'
  | 'journeys-empty'
  | 'saved-brief'
  | 'save-journeys';
export interface PlanningData {
  page: 'brief' | 'plan' | 'journeys';
  sample: typeof studioSample;
  save?: StepSave;
  writing?: boolean;
  why?: 'writing' | 'journeys' | 'save';
  open?: ChangeDetail;
  answer?: boolean;
  talk: readonly AgentMessage[];
  facts: StudioState;
  /** The commands the pages show as code (Plan's foot names `ape add`), so the data check reads them. */
  code: readonly string[];
}
export type StudioPlanningProps = PlanningData & { state: PlanningState };

export const opened: ChangeDetail = {
  id: 'C-002',
  file: 'plan/changes/C-002-write-a-note.md',
  steps: [
    'A note field and one Save button on the member’s home',
    'The draft is kept on the phone until the save answers',
    'A failed save says so and keeps every word',
  ],
  checks: [
    'A member writes a note and finds it in the list',
    'Offline, the draft survives closing the app',
    'pnpm verify passes',
  ],
};

const sample = studioSample;
const branch = 'main';
const said = (talk: readonly AgentMessage[]) => talk.filter((message) => message.from !== 'system');
const writing = (text: string): readonly AgentMessage[] => [
  { from: 'you', text },
  { from: 'agent', text: 'On it.', busy: true },
];
const unsaved = (files: readonly string[]): StepSave => ({ state: 'unsaved', files, branch });
const busy = (file: string) =>
  ({ writing: true, why: 'writing', save: { state: 'writing', files: [file], branch } }) as const;
const changeFiles = sample.milestones.flatMap((milestone) =>
  milestone.changes.map(
    (change) =>
      `plan/changes/${change.id}-${change.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}.md`,
  ),
);
type Definition = Pick<PlanningData, 'page'> & Partial<Omit<PlanningData, 'page' | 'facts'>>;
/** D2's approved data: files, conversations and states travel in the scene's props. */
const definitions: Record<PlanningState, Definition> = {
  'save-brief': {
    page: 'brief',
    why: 'save',
    save: unsaved(['plan/brief.md']),
    talk: said(sample.talk.brief),
  },
  'writing-brief': {
    page: 'brief',
    ...busy('plan/brief.md'),
    talk: writing('Yes. And nobody should ever lose a word.'),
  },
  'brief-answer': {
    page: 'brief',
    answer: true,
    sample: {
      ...sample,
      brief: {
        ...sample.brief,
        questions: [
          ...sample.brief.questions.slice(0, 1),
          { question: 'Who may read a member\u2019s notes in the console?' },
          { question: 'How long may a note be?', choice: 'length' },
        ],
      },
    },
    talk: said(sample.talk.brief),
  },
  'save-plan': {
    page: 'plan',
    why: 'save',
    save: unsaved(['plan/roadmap.md', ...changeFiles, 'plan/brief.md', 'plan/extensions.md']),
    talk: said(sample.talk.plan),
  },
  'writing-plan': {
    page: 'plan',
    sample: { ...sample, milestones: [], extensions: [] },
    ...busy('plan/roadmap.md'),
    talk: writing('Looks right. Make the plan'),
  },
  'plan-change': { page: 'plan', open: opened, talk: said(sample.talk.plan) },
  'journeys-empty': { page: 'journeys', sample: { ...sample, journeys: [] }, why: 'journeys' },
  'saved-brief': {
    page: 'brief',
    save: { state: 'saved', files: ['plan/brief.md'], branch, commit: '5d21c07' },
    talk: said(sample.talk.brief),
  },
  'save-journeys': {
    page: 'journeys',
    save: unsaved(['plan/journeys.md']),
    talk: said(sample.talk.journeys),
  },
};

export function planningData(state: PlanningState): PlanningData {
  const definition = definitions[state];
  return {
    ...definition,
    sample: definition.sample ?? sample,
    talk: definition.talk ?? [],
    code: ['ape add'],
    facts: {
      product: sample.product,
      agents: { file: null, found: [] },
      runs: {},
      seeds: [],
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      chats: definition.writing
        ? [{ id: definition.page, title: definition.page, state: 'running', agent: 'claude' }]
        : [],
    },
  };
}
