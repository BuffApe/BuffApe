// Draft P4's site sections as an owner saves them: each a versioned block (`v`) the editor
// produces, a page a list of them. Sample content for the made-up Mossgate, as in P1 and P2.
import type { Link } from './content-p2-data.ts';
import type { Action, Section } from './content-p4-types.ts';

export type * from './content-p4-types.ts';
export const start: Action = { label: 'Start free', path: '/sign-up' };
const docs: Action = { label: 'Read the docs', path: '/docs' };

const hero: Section = {
  id: 'h1',
  type: 'hero',
  v: 1,
  title: 'Your team’s work, in sync',
  text: 'Mossgate keeps files, notes and decisions in one shared space, on every computer.',
  primary: start,
  secondary: docs,
  image: { alt: 'A shared space open on a laptop', scene: 'desk' },
};
const features: Section = {
  id: 'f1',
  type: 'features',
  v: 1,
  title: 'Everything in one place',
  text: 'No more hunting for the latest file.',
  items: [
    { icon: 'refresh-cw', title: 'Always up to date', text: 'Changes reach everyone in seconds.' },
    { icon: 'lock', title: 'Private by default', text: 'Only the people you invite see a space.' },
    { icon: 'download', title: 'Yours to keep', text: 'Export everything, any time, as files.' },
  ],
};
const steps: Section = {
  id: 's1',
  type: 'steps',
  v: 1,
  title: 'Up and running in minutes',
  items: [
    { title: 'Make a space', text: 'Name it after a project or a team.' },
    { title: 'Invite your team', text: 'Send a link; they join with their email.' },
    { title: 'Work as usual', text: 'Save files as you always do. Mossgate syncs them.' },
  ],
};
const quote: Section = {
  id: 'q1',
  type: 'quote',
  v: 1,
  text: 'We stopped asking “which version is this?” The week we switched, it just went away.',
  name: 'Tomás Reyes',
  role: 'Studio lead, Fernhill',
};
const faq: Section = {
  id: 'a1',
  type: 'faq',
  v: 1,
  title: 'Questions, answered',
  items: [
    { q: 'Is there a free plan?', a: 'Yes. Up to three people, for as long as you like.' },
    { q: 'Can I export my data?', a: 'Any time, as plain files. Nothing is locked in.' },
    { q: 'Does it work offline?', a: 'Yes. Changes sync when you are back online.' },
  ],
};
export const latest: Section = {
  id: 'c1',
  type: 'cards',
  v: 1,
  title: 'From the blog',
  items: [
    {
      title: 'How we made sync three times faster',
      text: 'Smaller changes, sent sooner.',
      path: '/blog/faster-sync',
      label: 'Engineering',
      image: { alt: 'Rolling hills at dawn', scene: 'hills' },
    },
    {
      title: 'Five ways teams use shared spaces',
      text: 'From release notes to onboarding.',
      path: '/blog/five-ways',
      label: 'Guides',
      image: { alt: 'A board of notes', scene: 'board' },
    },
    {
      title: 'Mossgate 3.2 is out',
      text: 'Faster sync and a new export.',
      path: '/blog/3-2',
      label: 'Releases',
      image: { alt: 'A laptop on a desk', scene: 'desk' },
    },
  ],
};
const band: Section = {
  id: 'b1',
  type: 'band',
  v: 1,
  title: 'Try it with your team',
  text: 'Free for up to three people. No card needed.',
  action: start,
  tone: 'brand',
};

export const home: readonly Section[] = [hero, features, steps, quote, faq, latest, band];

export const landing: readonly Section[] = [
  {
    id: 'h2',
    type: 'hero',
    v: 1,
    title: 'Three months of Team, on us',
    text: 'Move your team to Mossgate before January 31 and pay nothing until spring.',
    primary: { label: 'Claim the offer', path: '/sign-up?offer=winter' },
    image: { alt: 'Rolling hills at dawn', scene: 'hills' },
  },
  {
    id: 'f2',
    type: 'features',
    v: 1,
    items: [
      { icon: 'clock', title: 'Set up in an afternoon', text: 'Bring your folders as they are.' },
      { icon: 'users', title: 'The whole team', text: 'Every seat free for three months.' },
      { icon: 'x', title: 'Cancel any time', text: 'Keep your files if you leave.' },
    ],
  },
  quote,
  {
    id: 'a2',
    type: 'faq',
    v: 1,
    title: 'About the offer',
    items: [
      { q: 'Who can claim it?', a: 'Any new team, of any size.' },
      { q: 'What happens after three months?', a: 'Team’s usual price, or switch to Free.' },
    ],
  },
  {
    id: 'b2',
    type: 'band',
    v: 1,
    title: 'Offer ends January 31',
    action: { label: 'Claim the offer', path: '/sign-up?offer=winter' },
    tone: 'brand',
  },
];

export const about: readonly Section[] = [
  {
    id: 'h3',
    type: 'hero',
    v: 1,
    title: 'We make shared work calm',
    text: 'A small team, building one tool well since 2021.',
  },
  {
    id: 't1',
    type: 'text',
    v: 1,
    title: 'Our story',
    paragraphs: [
      'Mossgate started in a shared studio, where three of us kept saving over each other’s files. We built a tool to stop it, and other studios asked for it.',
      'Today, teams in forty countries keep their work in Mossgate. We are still small, and we still answer every email ourselves.',
    ],
  },
  {
    id: 'f3',
    type: 'features',
    v: 1,
    title: 'What we care about',
    items: [
      { title: 'Plain files', text: 'Your work stays readable without us.' },
      { title: 'Quiet software', text: 'No badges, no streaks, no noise.' },
      { title: 'Fair prices', text: 'One price per person, nothing hidden.' },
      { title: 'Real answers', text: 'A person replies, usually the same day.' },
    ],
  },
  {
    id: 'q2',
    type: 'quote',
    v: 1,
    text: 'Build the tool you would want to use every day, then stop adding to it.',
    name: 'Ada Lindqvist',
    role: 'Founder',
  },
  {
    id: 'b3',
    type: 'band',
    v: 1,
    title: 'We are hiring',
    text: 'Two roles open, both remote.',
    action: { label: 'See the roles', path: '/jobs' },
    tone: 'quiet',
  },
];

export const pricing: readonly Section[] = [
  {
    id: 'h4',
    type: 'hero',
    v: 1,
    title: 'Simple prices, per person',
    text: 'Start free. Pay only when your team grows.',
  },
  {
    id: 'p1',
    type: 'plans',
    v: 1,
    currency: 'USD',
    plans: [
      {
        name: 'Free',
        price: 0,
        text: 'For trying it out.',
        points: ['Up to 3 people', '2 spaces', '5 GB'],
        action: start,
      },
      {
        name: 'Team',
        price: 8,
        per: 'person',
        text: 'For most teams.',
        points: ['Unlimited people', 'Unlimited spaces', '1 TB'],
        action: { label: 'Start a trial', path: '/sign-up?plan=team' },
        popular: true,
      },
      {
        name: 'Business',
        price: 16,
        per: 'person',
        text: 'For teams with rules to follow.',
        points: ['Everything in Team', 'Single sign-on', 'Audit log'],
        action: { label: 'Talk to us', path: '/contact' },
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
  },
  {
    id: 'a3',
    type: 'faq',
    v: 1,
    title: 'Pricing questions',
    items: [
      { q: 'Who counts as a person?', a: 'Anyone you invite to a space.' },
      { q: 'Can I change plans later?', a: 'Yes, any time. We prorate the difference.' },
      { q: 'Do you offer discounts?', a: 'Half price for schools and non-profits.' },
    ],
  },
  { ...band, id: 'b4' },
];

/** The site's menu on a campaign page: none, so the one call to action stands alone. */
export const noMenu: readonly Link[] = [];

/** The showcase's sections, each with its variant. */
export const variants = {
  hero: { ...hero, image: undefined },
  heroImage: hero,
  features,
  featuresPlain: about[2] as Section,
  steps,
  quote,
  quotePlain: { ...quote, id: 'q3', role: undefined } as Section,
  faq,
  cards: latest,
  cardsPlain: {
    ...latest,
    id: 'c2',
    title: undefined,
    items: latest.type === 'cards' ? latest.items.map((i) => ({ ...i, image: undefined })) : [],
  } as Section,
  band,
  bandQuiet: about[4] as Section,
  plans: pricing[1] as Section,
} satisfies Record<string, Section>;
