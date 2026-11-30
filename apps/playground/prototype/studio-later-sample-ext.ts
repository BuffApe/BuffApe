// Extensions for the later moments, for Notes: BuffCore's own extensions (feedback, waitlist,
// payments) with the facts the packages declare and invented signals; an upgrade to the next
// BuffCore; and Waitlist as the extension a person makes. Invented for the drawing.
import type {
  AddSample,
  AuthorSample,
  ExtensionsSample,
  ExtItem,
  UpgradeSample,
} from '../admin/src/prototype/views.ts';

const base = {
  by: 'BuffCore',
  version: '0.7.4',
  licence: 'Apache-2.0',
  ai: false,
  places: [],
  errors: '0.02',
} as const;

const feedback: ExtItem = {
  ...base,
  id: 'feedback',
  name: 'Feedback',
  why: 'Members send feedback from the app, and the Owner reads it and closes it in the console.',
  reviewed: '2026-10-02',
  sections: ['Feedback'],
  screens: ['Send feedback'],
  reads: 'Members’ own words (content)',
  roles: 'Members send; the Owner reads and closes',
  writes: 'feedback_items',
  runs: 9870,
  last: '2026-10-26',
  added: true,
  update: { v: '0.7.5', kind: 'wait', day: '2026-10-31' },
  fit: 'update',
  fitVersion: '0.8.0',
};

const waitlist: ExtItem = {
  ...base,
  id: 'waitlist',
  name: 'Waitlist',
  why: 'A launch page where people join a waitlist by email, each with a referral link that moves them up, and invitations the Owner sends in batches.',
  reviewed: '2026-10-06',
  sections: ['Waitlist'],
  screens: ['The launch page and join form'],
  reads: 'People’s email addresses (contact)',
  roles: 'Anyone joins; the Owner sends the invitations',
  writes: 'waitlist_entries',
  runs: 4410,
  errors: '0.04',
  last: '2026-10-22',
  added: true,
  update: { v: '0.7.5', kind: 'security' },
  fit: 'blocked',
  fitVersion: '0.8.0',
};

const payments: ExtItem = {
  ...base,
  id: 'payments',
  name: 'Payments',
  why: 'Plans and one-off payments through Stripe Checkout, the customer’s portal to change plan or cancel, and failed payments in the console.',
  reviewed: '2026-10-02',
  sections: ['Payments'],
  screens: ['Choose a plan'],
  reads: 'The address each customer gives Stripe (contact); cards never touch your server',
  roles: 'Owners see payments; members buy a plan',
  writes: 'payments_customers',
  runs: 6120,
  last: '2026-10-26',
  added: false,
  price: 'You pay your processor, never BuffCore',
  places: [
    {
      to: 'Stripe, your own account',
      host: 'api.stripe.com',
      what: 'The customer’s email and the plan; the card goes straight to Stripe',
    },
  ],
};

export const ext: ExtensionsSample = {
  product: 'Notes',
  items: [feedback, waitlist, payments],
  sharing: true,
  suggested: [
    {
      id: 'payments',
      why: 'Your brief says Notes may one day charge for suggested titles past a free number. Payments is how, and the price stays yours to approve.',
    },
  ],
};

export const extScenes: Record<string, string> = {
  feedback: 'feedback-send',
  waitlist: 'waitlist-launch',
  payments: 'payments-choose',
};

export const add: AddSample = { change: 'C-018', command: 'ape add @buffcore/payments' };

export const upgrade: UpgradeSample = {
  change: 'C-020',
  from: '0.7.4',
  to: '0.8.0',
  coder: 'Codex',
  steps: [
    { state: 'done', key: 'plan' },
    { state: 'wait', key: 'pre' },
    { state: 'next', key: 'rehearse' },
    { state: 'next', key: 'build' },
    { state: 'next', key: 'merge' },
  ],
  notes: [
    'A rule’s “when” becomes “on”. The upgrade command rewrites this product’s rules in the change.',
    'Sign-in codes last 10 minutes instead of 15.',
    'The server runs Node 24.21; the deploy brings it with the release.',
  ],
  blocked: { id: 'Waitlist', v: '0.7.4', by: 'BuffCore', fixIn: '0.8.0', remove: false },
};

export const author: AuthorSample = {
  id: 'waitlist',
  name: 'Waitlist',
  by: 'Noor Haddad',
  line: 'People join a waitlist by email, each with a referral link that moves them up; the Owner sends invitations in batches.',
  version: '1.0.0-rc.2',
  tests: 38,
  adds: [
    {
      icon: 'layers',
      kind: 'table',
      text: 'waitlist_entries: one row per address, with its referral code, source and when it joined',
    },
    {
      icon: 'file-text',
      kind: 'actions',
      text: 'join, get status and invite, each with its right',
    },
    { icon: 'send', kind: 'events', text: 'waitlist.joined and waitlist.invited' },
    {
      icon: 'clock',
      kind: 'rule',
      text: 'Inviting waits for the Owner; no machine or agent does it',
    },
    {
      icon: 'monitor',
      kind: 'section',
      text: 'Waitlist: who is waiting, and the invitations sent',
    },
    {
      icon: 'smartphone',
      kind: 'screen',
      text: 'The launch page and join form, and the status page',
    },
    { icon: 'eye', kind: 'numbers', text: 'Joined and invited' },
  ],
  grant: [
    { kind: 'reads', text: 'The email addresses of the people who join' },
    { kind: 'writes', text: 'Only its own tables' },
    { kind: 'sends', text: 'Emails, through the product’s own email service' },
    { kind: 'outside', text: 'Nothing' },
    { kind: 'ai', text: 'None' },
  ],
  samples: [{ name: 'Notes', scene: 'waitlist-launch' }],
  checks: ['conventions', 'grant', 'privacy', 'strings', 'screens', 'tests'],
};
