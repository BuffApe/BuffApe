// The workbench studio's sample: the playground's own product, Notes, taken through the loop. Its
// brief and journeys are `plan/brief.md` and `plan/journeys.md`; the rest (the plan, the agents'
// words, the versions) is made up for the drawing. Nothing here is wired.
import type {
  AgentRow,
  LoopSample,
  PlanExtension,
  PlanMilestone,
  RoleRow,
} from '../admin/src/prototype/views.ts';
import { studioDirections } from './studio-sample-brand.ts';
import { studioFs } from './studio-sample-fs.ts';
import { studioJourneys } from './studio-sample-journeys.ts';
import { studioProto } from './studio-sample-proto.ts';
import { studioTalk } from './studio-sample-talk.ts';

export const studioPerson = 'Noor Haddad';

export const studioAgents: AgentRow[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    by: 'Anthropic',
    state: 'ready',
    auth: 'plan',
    job: 'default',
  },
  { id: 'codex', name: 'Codex', by: 'OpenAI', state: 'ready', auth: 'key', job: 'codes' },
  { id: 'antigravity', name: 'Antigravity', by: 'Google', state: 'signin' },
  { id: 'opencode', name: 'OpenCode', by: 'Open source', state: 'missing' },
  { id: 'cursor', name: 'Cursor', by: 'Anysphere', state: 'soon' },
  { id: 'muse', name: 'Muse', by: 'Meta', state: 'soon' },
  { id: 'grok', name: 'Grok', by: 'xAI', state: 'soon' },
];

const roles: RoleRow[] = [
  { id: 'loop' },
  { id: 'planning' },
  { id: 'design' },
  { id: 'coding', who: 'codex' },
  { id: 'tests' },
  { id: 'validation' },
  { id: 'fixes' },
];

/** The milestones and their changes: each change is a file in `plan/changes/`. */
export const studioMilestones: PlanMilestone[] = [
  {
    id: 'M1',
    name: 'Write and keep',
    done: 'Done, this is a working notes app.',
    changes: [
      { id: 'C-001', name: 'Members sign in', touches: ['accounts'] },
      { id: 'C-002', name: 'Write a note', touches: ['notes'], after: ['C-001'] },
      { id: 'C-003', name: 'The notes list', touches: ['notes'], after: ['C-002'] },
      {
        id: 'C-004',
        name: 'Support finds a member’s notes',
        touches: ['notes', 'audit'],
        after: ['C-003'],
      },
    ],
  },
  {
    id: 'M2',
    name: 'A title for every note',
    changes: [
      { id: 'C-005', name: 'Suggested titles', touches: ['notes', 'titles'], after: ['C-003'] },
      { id: 'C-006', name: 'Larger text, two languages', touches: ['settings'], after: ['C-003'] },
    ],
  },
  {
    id: 'M3',
    name: 'Never lose a word',
    changes: [
      {
        id: 'C-007',
        name: 'Drafts that survive a bad network',
        touches: ['notes', 'drafts'],
        after: ['C-002'],
      },
      {
        id: 'C-008',
        name: 'Members say what is wrong',
        touches: ['feedback'],
        uses: ['feedback'],
        after: ['C-004'],
      },
    ],
  },
];

/** BuffCore's own extensions, as the plan picks them. */
export const studioExtensions: PlanExtension[] = [
  {
    id: 'feedback',
    name: 'Feedback',
    by: 'BuffCore',
    why: 'Members say what is wrong, from the app.',
    picked: 'agent',
  },
  {
    id: 'waitlist',
    name: 'Waitlist',
    by: 'BuffCore',
    why: 'Let people in a few at a time, with invite codes.',
    picked: 'agent',
  },
  {
    id: 'payments',
    name: 'Payments',
    by: 'BuffCore',
    why: 'A paid plan for AI titles, through your own Stripe account.',
    price: 'You pay your processor, never BuffCore',
    picked: 'you',
  },
];

export const studioSample: LoopSample = {
  // The approved drawing offers every agent for every work, as a contained studio does.
  contained: true,
  product: {
    name: 'Notes',
    branch: 'main',
    agent: { name: 'Claude Code', line: 'Codex codes · Claude Code validates' },
  },
  person: studioPerson,
  agents: studioAgents,
  roles,
  brief: {
    what: 'Notes is a quiet place to write something down before it is forgotten: one field, one button, and a list that keeps each note with its title and the day it was written. A suggested title means nobody has to name a note.',
    who: [
      {
        role: 'A member',
        where: 'app',
        note: 'A phone or a browser, a quiet moment, thirty seconds.',
      },
      {
        role: 'A person returning',
        where: 'app',
        note: 'A list written over weeks, some of it long.',
      },
      {
        role: 'A support operator',
        where: 'console',
        note: 'Answers “where did my note go?”, with the audit right.',
      },
    ],
    kind: 'B2C',
    earns:
      'It does not earn yet: Notes is the reference product. If it ever charges, it would be a small plan for AI titles past a free number, and any price is yours to approve.',
    must: [
      'Write a note and keep it before it is lost',
      'A suggested title, never required',
      'The list, newest first, with each note’s day and words',
      'Writing works on a bad network, and no word is lost',
    ],
    later: ['Editing or deleting a note', 'Search, tags and folders', 'Sharing between accounts'],
    questions: [
      {
        question: 'Do people edit a note after saving it?',
        answer: 'Not this time: write and keep.',
      },
      { question: 'Which languages from day one?', answer: 'English and Spanish, the whole app.' },
      { question: 'How long may a note be?', choice: 'length' },
    ],
  },
  choices: {
    length: {
      question: 'How long may a note be?',
      options: [
        { id: '2000', label: 'Up to 2,000 characters' },
        { id: 'none', label: 'No limit' },
      ],
      pick: '2000',
      why: 'A note is one thought; 2,000 characters is a page. The list and the suggested title both stay fast.',
    },
    m1: {
      question: 'What goes in M1?',
      options: [
        { id: 'write', label: 'Writing and the list: four changes, live sooner' },
        { id: 'titles', label: 'Writing, the list and suggested titles: five changes' },
      ],
      pick: 'write',
      why: 'The brief asks to write, keep and find. Suggested titles come next, in M2.',
    },
    first: {
      question: 'What does a new member see first?',
      options: [
        { id: 'welcome', label: 'A welcome with the first note ready to write' },
        { id: 'empty', label: 'The empty list and a tip' },
      ],
      pick: 'welcome',
      why: 'A new member has thirty seconds and one thought: the welcome puts the field where they already are.',
    },
    list: {
      question: 'How much of a long note does the list show?',
      options: [
        { id: 'first', label: 'Its first lines' },
        { id: 'all', label: 'All of it' },
      ],
      pick: 'first',
      why: 'The list is for finding a note again; a long one never pushes the next off the screen.',
    },
  },
  milestones: studioMilestones,
  extensions: studioExtensions,
  directions: studioDirections.directions,
  brandPick: studioDirections.pick,
  journeys: studioJourneys,
  proto: studioProto,
  fs: studioFs,
  talk: studioTalk,
};
