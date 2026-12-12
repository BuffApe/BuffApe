// The about and pricing templates' sample content (P4). "Our story" is plain blocks (a heading
// and paragraphs, publish's own), drawn in the reading column between sections (the owner's
// decision, 2026-12-10); pricing is hero, plans with the comparison, FAQ and the closing band.
import type { SavedBlock } from '@buffcore/contracts/content';
import { START, section, tryIt } from './home.ts';

export const about: SavedBlock[] = [
  section('h3', 'hero', {
    title: 'We make shared work calm',
    text: 'A small team, building one tool well since 2021.',
  }),
  { id: 't1', type: 'heading', version: 1, settings: { level: 2, text: 'Our story' } },
  {
    id: 't2',
    type: 'paragraph',
    version: 1,
    settings: {
      text: 'We started in a shared studio, where three of us kept saving over each other’s files. We built a tool to stop it, and other studios asked for it.',
    },
  },
  {
    id: 't3',
    type: 'paragraph',
    version: 1,
    settings: {
      text: 'Today, teams in forty countries keep their work with us. We are still small, and we still answer every email ourselves.',
    },
  },
  section('f3', 'features', {
    title: 'What we care about',
    items: [
      { title: 'Plain files', text: 'Your work stays readable without us.' },
      { title: 'Quiet software', text: 'No badges, no streaks, no noise.' },
      { title: 'Fair prices', text: 'One price per person, nothing hidden.' },
      { title: 'Real answers', text: 'A person replies, usually the same day.' },
    ],
  }),
  section('q2', 'quote', {
    text: 'Build the tool you would want to use every day, then stop adding to it.',
    name: 'Ada Lindqvist',
    role: 'Founder',
  }),
  section('b3', 'band', {
    title: 'We are hiring',
    text: 'Two roles open, both remote.',
    actionLabel: 'See the roles',
    actionLink: '/jobs',
    tone: 'quiet',
  }),
];

export const pricing: SavedBlock[] = [
  section('h4', 'hero', {
    title: 'Simple prices, per person',
    text: 'Start free. Pay only when your team grows.',
  }),
  section('p1', 'plans', {
    currency: 'USD',
    plans: [
      {
        name: 'Free',
        price: 0,
        text: 'For trying it out.',
        points: ['Up to 3 people', '2 spaces', '5 GB'],
        actionLabel: START.primaryLabel,
        actionLink: START.primaryLink,
      },
      {
        name: 'Team',
        price: 8,
        per: 'person',
        text: 'For most teams.',
        points: ['Unlimited people', 'Unlimited spaces', '1 TB'],
        actionLabel: 'Start a trial',
        actionLink: '/sign-up?plan=team',
        popular: true,
      },
      {
        name: 'Business',
        price: 16,
        per: 'person',
        text: 'For teams with rules to follow.',
        points: ['Everything in Team', 'Single sign-on', 'Audit log'],
        actionLabel: 'Talk to us',
        actionLink: '/contact',
      },
    ],
    compare: [
      { label: 'People', cells: ['3', 'Unlimited', 'Unlimited'] },
      { label: 'Storage', cells: ['5 GB', '1 TB', '5 TB'] },
      { label: 'Version history', cells: ['30 days', '1 year', 'Forever'] },
      { label: 'Offline', cells: [true, true, true] },
      { label: 'Single sign-on', cells: [false, false, true] },
      { label: 'Audit log', cells: [false, false, true] },
    ],
  }),
  section('a3', 'faq', {
    title: 'Pricing questions',
    items: [
      { question: 'Who counts as a person?', answer: 'Anyone you invite to a space.' },
      {
        question: 'Can I change plans later?',
        answer: 'Yes, any time. We prorate the difference.',
      },
      { question: 'Do you offer discounts?', answer: 'Half price for schools and non-profits.' },
    ],
  }),
  { ...tryIt, id: 'b4' },
];
