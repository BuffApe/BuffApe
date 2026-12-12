// Draft P3's sample data, continued: a block's next version and what the deploy check finds,
// the templates, the starter drafts and the agent's talk. Every value is made up.
import type { PieceId } from './content-p3-data.ts';

export interface BlockChange {
  type: string;
  name: string;
  from: number;
  to: number;
  branch: string;
  /** What changes, as the version's notes say. */
  notes: readonly string[];
  upgrade: string;
  live: number;
  drafts: number;
  broken: readonly Broken[];
  checkedAt: string;
}
export interface Broken {
  id: string;
  title: string;
  path: string;
  status: 'live' | 'draft';
  field: string;
  value: string;
}

const change = {
  type: 'docs.callout',
  name: 'Callout',
  from: 2,
  to: 3,
  branch: 'content/callout-title',
  notes: [
    'Adds an optional title above the text.',
    'The tone “danger” becomes “critical”.',
    'Text is limited to 600 characters.',
  ],
  upgrade: 'upgrades/callout-3.ts',
  live: 14,
  drafts: 3,
  checkedAt: '2026-12-10T14:20:00Z',
};

export const cleanChange: BlockChange = { ...change, broken: [] };

export const breakingChange: BlockChange = {
  ...change,
  broken: [
    {
      id: 'r-21',
      title: 'Migrating from version 1',
      path: '/docs/migrate',
      status: 'live',
      field: 'body[4].settings.text',
      value: '812 characters; at most 600',
    },
    {
      id: 'r-34',
      title: 'Limits and quotas',
      path: '/docs/limits',
      status: 'draft',
      field: 'body[2].settings.text',
      value: '640 characters; at most 600',
    },
  ],
};

export type TemplateSample = 'home' | 'landing' | 'about' | 'pricing' | 'post';
export interface Template {
  key: string;
  name: string;
  piece: PieceId;
  kind: string;
  /** What it is for, in the piece's words. */
  line: string;
  blocks: number;
  sample: TemplateSample;
}

export const templates: readonly Template[] = [
  {
    key: 'site.home',
    name: 'Home',
    piece: 'site',
    kind: 'Page',
    line: 'What it is, three reasons, and one way in.',
    blocks: 4,
    sample: 'home',
  },
  {
    key: 'site.landing',
    name: 'Landing',
    piece: 'site',
    kind: 'Page',
    line: 'One offer and one call to action, for a campaign.',
    blocks: 3,
    sample: 'landing',
  },
  {
    key: 'site.about',
    name: 'About',
    piece: 'site',
    kind: 'Page',
    line: 'Who you are, what you believe, and the people.',
    blocks: 3,
    sample: 'about',
  },
  {
    key: 'site.pricing',
    name: 'Pricing',
    piece: 'site',
    kind: 'Page',
    line: 'Plans side by side, then the questions people ask.',
    blocks: 3,
    sample: 'pricing',
  },
  {
    key: 'blog.post',
    name: 'Post',
    piece: 'blog',
    kind: 'Post',
    line: 'A cover, a lead paragraph and room to write.',
    blocks: 3,
    sample: 'post',
  },
];

/** The starter drafts the first run made, shown once in the console. */
export const starters = [
  { id: 's1', title: 'Welcome to the blog', path: '/blog/welcome', template: 'Post' },
  {
    id: 's2',
    title: 'What we are working on',
    path: '/blog/what-we-are-working-on',
    template: 'Post',
  },
] as const;

/** What the agent's panel says beside the Content place. */
export const talk = [
  { from: 'you' as const, text: 'Can we add a blog next to the docs?' },
  {
    from: 'agent' as const,
    text: 'Yes. Blog is a piece: it adds posts at /blog, two blocks, a post template and a Blog link in the top bar. Adding it is a change on its own branch.',
  },
];
