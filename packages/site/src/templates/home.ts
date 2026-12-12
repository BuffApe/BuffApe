// The home and landing templates' sample content (P4): a starter draft the owner rewrites, for a
// made-up product that keeps a team's files in sync. Content, not words of the product's own: a
// template's blocks are saved as written, in the language the owner picks.
import type { SavedBlock } from '@buffcore/contracts/content';

/** A section at version 1, with its ID in the body. */
export const section = (
  id: string,
  name: string,
  settings: Record<string, unknown>,
): SavedBlock => ({
  id,
  type: `site.${name}`,
  version: 1,
  settings,
});

export const START = { primaryLabel: 'Start free', primaryLink: '/sign-up' };

export const quote = section('q1', 'quote', {
  text: 'We stopped asking “which version is this?” The week we switched, it just went away.',
  name: 'Tomás Reyes',
  role: 'Studio lead, Fernhill',
});

export const tryIt = section('b1', 'band', {
  title: 'Try it with your team',
  text: 'Free for up to three people. No card needed.',
  actionLabel: 'Start free',
  actionLink: '/sign-up',
  tone: 'brand',
});

export const home: SavedBlock[] = [
  section('h1', 'hero', {
    title: 'Your team’s work, in sync',
    text: 'Keep files, notes and decisions in one shared space, on every computer.',
    ...START,
    secondaryLabel: 'Read the docs',
    secondaryLink: '/docs',
  }),
  section('f1', 'features', {
    title: 'Everything in one place',
    text: 'No more hunting for the latest file.',
    items: [
      {
        icon: 'refresh-cw',
        title: 'Always up to date',
        text: 'Changes reach everyone in seconds.',
      },
      {
        icon: 'lock',
        title: 'Private by default',
        text: 'Only the people you invite see a space.',
      },
      { icon: 'download', title: 'Yours to keep', text: 'Export everything, any time, as files.' },
    ],
  }),
  section('s1', 'steps', {
    title: 'Up and running in minutes',
    items: [
      { title: 'Make a space', text: 'Name it after a project or a team.' },
      { title: 'Invite your team', text: 'Send a link; they join with their email.' },
      { title: 'Work as usual', text: 'Save files as you always do. They stay in sync.' },
    ],
  }),
  quote,
  section('a1', 'faq', {
    title: 'Questions, answered',
    items: [
      {
        question: 'Is there a free plan?',
        answer: 'Yes. Up to three people, for as long as you like.',
      },
      {
        question: 'Can I export my data?',
        answer: 'Any time, as plain files. Nothing is locked in.',
      },
      { question: 'Does it work offline?', answer: 'Yes. Changes sync when you are back online.' },
    ],
  }),
  section('c1', 'cards', {
    title: 'From the blog',
    items: [
      {
        title: 'How we made sync three times faster',
        text: 'Smaller changes, sent sooner.',
        link: '/blog/faster-sync',
        label: 'Engineering',
      },
      {
        title: 'Five ways teams use shared spaces',
        text: 'From release notes to onboarding.',
        link: '/blog/five-ways',
        label: 'Guides',
      },
      {
        title: 'Version 3.2 is out',
        text: 'Faster sync and a new export.',
        link: '/blog/3-2',
        label: 'Releases',
      },
    ],
  }),
  tryIt,
];

const OFFER = { primaryLabel: 'Claim the offer', primaryLink: '/sign-up?offer=winter' };

export const landing: SavedBlock[] = [
  section('h2', 'hero', {
    title: 'Three months of Team, on us',
    text: 'Move your team over before January 31 and pay nothing until spring.',
    ...OFFER,
  }),
  section('f2', 'features', {
    items: [
      { icon: 'clock', title: 'Set up in an afternoon', text: 'Bring your folders as they are.' },
      { icon: 'users', title: 'The whole team', text: 'Every seat free for three months.' },
      { icon: 'x', title: 'Cancel any time', text: 'Keep your files if you leave.' },
    ],
  }),
  quote,
  section('a2', 'faq', {
    title: 'About the offer',
    items: [
      { question: 'Who can claim it?', answer: 'Any new team, of any size.' },
      {
        question: 'What happens after three months?',
        answer: 'Team’s usual price, or switch to Free.',
      },
    ],
  }),
  section('b2', 'band', {
    title: 'Offer ends January 31',
    actionLabel: OFFER.primaryLabel,
    actionLink: OFFER.primaryLink,
    tone: 'brand',
  }),
];
