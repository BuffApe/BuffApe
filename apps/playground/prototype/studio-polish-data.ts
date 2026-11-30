// The served studio's facts for the calm-studio scenes: a product a few weeks in, with a plan of
// ten milestones and fifty-odd changes, the default agent ready and a second agent not found.
// Sample data only: every scene reads these same facts, so the pages agree with one another.
import type { StudioState } from '@buffcore/contracts/workbench';

export type PolishLook =
  | 'agents'
  | 'agents-check-failed'
  | 'agents-two-ready'
  | 'plan'
  | 'plan-empty'
  | 'work'
  | 'settings'
  | 'board'
  | 'board-flat'
  | 'board-journey';

export const MILESTONES: readonly [string, string, readonly string[]][] = [
  [
    'M1',
    'Every screen is made from the same calm parts',
    [
      'Lists that select and act in bulk',
      'Toasts with undo',
      'One composer for every note',
      'Filter chips and saved views',
      'Empty, loading and error states',
      'The settings sheet',
    ],
  ],
  [
    'M2',
    'A member signs up and writes a first note',
    [
      'Members sign in',
      'Write a note',
      'The notes list',
      'A first-note welcome',
      'Recover an unsaved draft',
      'Show saving',
      'Name and photo on the profile',
    ],
  ],
  [
    'M3',
    'Notes are found in a second, by word or tag',
    [
      'Search as you type',
      'Highlight matching words',
      'Tags on a note',
      'Find notes with accented words',
      'Clear the search',
      'Recent searches',
    ],
  ],
  [
    'M4',
    'Notes survive a bad network and a closed tab',
    [
      'Save a draft offline',
      'Retry a save when back online',
      'Two devices edit one note',
      'A conflict, explained',
      'Restore a deleted note',
    ],
  ],
  [
    'M5',
    'A team shares a notebook and sees who changed what',
    [
      'Invite a teammate',
      'A shared notebook',
      'Who changed what, and when',
      'Comments on a note',
      'Mentions that notify',
      'Leave a notebook',
      'Roles: owner, editor, reader',
      'Move a note between notebooks',
    ],
  ],
  [
    'M6',
    'Reminders arrive when they matter, never twice',
    [
      'A reminder on a note',
      'Quiet hours',
      'The day follows the member’s time zone',
      'Snooze from the notification',
      'One reminder per device',
    ],
  ],
  [
    'M7',
    'Members pay for more space, and can always leave',
    [
      'Plans and prices',
      'Pay by card',
      'Receipts by email',
      'Change or cancel a plan',
      'Export every note',
      'Close an account',
    ],
  ],
  [
    'M8',
    'Support sees what a member sees, with their permission',
    [
      'Ask for help from any screen',
      'A member grants access for a day',
      'Support finds a member’s notes',
      'Every support read is logged',
    ],
  ],
  [
    'M9',
    'The app reads well in two languages and larger text',
    [
      'Spanish everywhere',
      'Larger text, same layout',
      'Dates and numbers per language',
      'Right-to-left check',
    ],
  ],
  [
    'M10',
    'Notes is ready for its first hundred members',
    [
      'A waitlist with a fair line',
      'Invites in batches',
      'Feedback from inside the app',
      'A week-one checklist',
      'Status page and alerts',
    ],
  ],
];

const TOUCHES = [
  'ui',
  'accounts',
  'search',
  'sync',
  'sharing',
  'reminders',
  'billing',
  'support',
  'i18n',
  'launch',
];

const pad = (n: number) => `C-${String(n).padStart(3, '0')}`;
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function planFacts(empty: boolean): NonNullable<StudioState['plan']> {
  const changes: NonNullable<StudioState['plan']>['changes'] = [];
  const milestones: NonNullable<StudioState['plan']>['milestones'] = [];
  let n = 0;
  MILESTONES.forEach(([id, name, titles], m) => {
    const ids: string[] = [];
    titles.forEach((title, i) => {
      n += 1;
      const change = pad(n);
      ids.push(change);
      const state =
        m === 0 || (m === 1 && i < 4)
          ? 'merged'
          : (m === 1 && i < 6) || (m === 2 && i === 0)
            ? 'started'
            : 'planned';
      changes.push({
        id: change,
        title,
        milestone: id,
        type: m === 0 ? 'design' : 'feature',
        dependsOn: i > 0 && i % 2 === 0 ? [pad(n - 1)] : [],
        touches: [TOUCHES[m] ?? 'ui', ...(i % 3 === 1 ? ['ui'] : [])],
        branch: `change/${change.toLowerCase()}-${slug(title)}`,
        state,
        ...(state === 'merged' ? { completedOnMain: true as const } : {}),
        file: `plan/changes/${change}-${slug(title)}.md`,
        goal: `${title}.`,
        steps: [
          'Draw it in the prototype',
          'Build it to the approved scenes',
          'Test it end to end',
        ],
        done: [`A member can see “${title.toLowerCase()}” working on a phone and a computer.`],
      });
    });
    milestones.push({ name: `${id} ${name}`, changes: ids });
  });
  return {
    brief: {
      sections: {
        what: 'A notes app for small teams that never loses a word.',
        who: 'Small teams who write together.',
      },
    },
    milestones: empty ? [] : milestones,
    changes: empty ? [] : changes,
    journeys: [
      { role: 'Member', where: 'app', names: ['Write a first note', 'Find a note'] },
      { role: 'Owner', where: 'admin', names: ['Invite a teammate'] },
    ],
    brand: null,
    // Saved on main, as a product a few weeks in is: no Save this step card.
    unsaved: [],
  };
}

/** The facts one served look reads. */
export function polishState(look: PolishLook): StudioState {
  const second = look === 'agents-two-ready' ? 'ready' : 'missing';
  return {
    product: { name: 'Notes', branch: 'main' },
    agents: {
      file: { default: 'claude', work: { coding: 'claude' }, level: 'review' },
      found: [
        { id: 'claude', state: 'ready' },
        { id: 'codex', state: second },
      ],
    },
    stack: {
      state: 'running',
      app: 'http://localhost:4302',
      admin: 'http://localhost:4301',
      api: '',
    },
    runs: {},
    seeds: [],
    committedLevel: 'review',
    effectiveLevel: 'review',
    plan: planFacts(look === 'plan-empty'),
  };
}

/** The page each look opens. */
export const polishPage = (look: PolishLook) =>
  look.startsWith('agents')
    ? 'agents'
    : look === 'plan-empty'
      ? 'plan'
      : look === 'settings'
        ? 'plan'
        : look.startsWith('board')
          ? 'work'
          : look;
