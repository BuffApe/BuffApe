// Draft P3's sample data: the pieces a product can add, their kinds, fields, blocks with how many
// live records use each, a block's next version and what the deploy check finds, and the
// templates. Every value is made up. Names and lines a piece shows come from its own catalog, so
// the studio draws them as data.

export type PieceId = 'publish' | 'docs' | 'blog' | 'site';

export interface Piece {
  id: PieceId;
  name: string;
  /** What it is, in the piece's own words. */
  line: string;
  version: string;
  kinds: number;
  blocks: number;
  templates: number;
  /** Live records of its kinds, and drafts not yet live. */
  live: number;
  drafts: number;
}

export const pieces: readonly Piece[] = [
  {
    id: 'docs',
    name: 'Docs',
    line: 'Documentation pages at /docs, with a sidebar, search and pages agents can read.',
    version: '1.0.0',
    kinds: 1,
    blocks: 7,
    templates: 0,
    live: 38,
    drafts: 5,
  },
  {
    id: 'blog',
    name: 'Blog',
    line: 'Posts at /blog, with topics, authors, an index and an RSS feed.',
    version: '1.0.0',
    kinds: 1,
    blocks: 2,
    templates: 1,
    live: 0,
    drafts: 2,
  },
  {
    id: 'site',
    name: 'Pages',
    line: 'Your site’s own pages: a home, a landing page, about and pricing.',
    version: '1.0.0',
    kinds: 1,
    blocks: 8,
    templates: 4,
    live: 0,
    drafts: 0,
  },
  {
    id: 'publish',
    name: 'Publish',
    line: 'The base every piece builds on: drafts, publishing, history, media and the deploy check.',
    version: '1.0.0',
    kinds: 0,
    blocks: 3,
    templates: 0,
    live: 0,
    drafts: 0,
  },
];

/** The pieces in the product, in the list's order: publish comes with the first one added. */
export const added: readonly PieceId[] = ['docs', 'blog', 'publish'];
/** Before blog is added. */
export const before: readonly PieceId[] = ['docs', 'publish'];

/** What adding blog brings, as its package declares it. */
export const blogAdds = {
  command: 'ape add @buffcore/blog',
  branch: 'content/add-blog',
  kind: { name: 'Post', path: '/blog/<slug>' },
  blocks: ['Pull quote', 'Related posts'],
  templates: ['Post'],
  menu: 'Blog',
  starters: 2,
} as const;

export type FieldFrom = 'core' | 'piece' | 'product';
export interface Field {
  name: string;
  type: string;
  from: FieldFrom;
  rule: 'required' | 'optional' | 'default';
  value?: string;
}

export interface Kind {
  id: string;
  name: string;
  piece: PieceId;
  layout: 'docs' | 'post' | 'page';
  path: string;
  listed: boolean;
  feed: boolean;
  fields: readonly Field[];
  live: number;
  drafts: number;
}

export const post: Kind = {
  id: 'blog.post',
  name: 'Post',
  piece: 'blog',
  layout: 'post',
  path: '/blog/<slug>',
  listed: true,
  feed: true,
  live: 0,
  drafts: 2,
  fields: [
    { name: 'title', type: 'text', from: 'core', rule: 'required' },
    { name: 'path', type: 'path', from: 'core', rule: 'required' },
    { name: 'summary', type: 'text', from: 'core', rule: 'optional' },
    { name: 'body', type: 'blocks', from: 'core', rule: 'default', value: '[]' },
    { name: 'cover', type: 'image', from: 'piece', rule: 'optional' },
    { name: 'topics', type: 'list', from: 'piece', rule: 'default', value: '[]' },
    { name: 'author', type: 'person', from: 'piece', rule: 'optional' },
    { name: 'featured', type: 'bool', from: 'piece', rule: 'default', value: 'false' },
    { name: 'series', type: 'text', from: 'product', rule: 'optional' },
  ],
};

/** Where the product's own field is declared. */
export const fieldSource = 'src/content/fields.ts';

export type SampleId =
  | 'callout'
  | 'steps'
  | 'tabs'
  | 'cards'
  | 'accordion'
  | 'code'
  | 'image'
  | 'quote'
  | 'related';

export interface BlockCard {
  type: string;
  name: string;
  piece: PieceId;
  version: number;
  /** Live records whose live version holds it, and drafts that do. */
  live: number;
  drafts: number;
  sample: SampleId;
}

export const docsBlocks: readonly BlockCard[] = [
  {
    type: 'docs.callout',
    name: 'Callout',
    piece: 'docs',
    version: 2,
    live: 14,
    drafts: 3,
    sample: 'callout',
  },
  {
    type: 'docs.steps',
    name: 'Steps',
    piece: 'docs',
    version: 1,
    live: 9,
    drafts: 1,
    sample: 'steps',
  },
  {
    type: 'docs.tabs',
    name: 'Tabs',
    piece: 'docs',
    version: 1,
    live: 0,
    drafts: 0,
    sample: 'tabs',
  },
  {
    type: 'docs.cards',
    name: 'Cards',
    piece: 'docs',
    version: 1,
    live: 6,
    drafts: 0,
    sample: 'cards',
  },
  {
    type: 'docs.code_group',
    name: 'Code group',
    piece: 'docs',
    version: 1,
    live: 11,
    drafts: 2,
    sample: 'code',
  },
  {
    type: 'docs.accordion',
    name: 'Accordion',
    piece: 'docs',
    version: 1,
    live: 1,
    drafts: 0,
    sample: 'accordion',
  },
  {
    type: 'docs.image',
    name: 'Image',
    piece: 'docs',
    version: 1,
    live: 5,
    drafts: 1,
    sample: 'image',
  },
];

export const blogBlocks: readonly BlockCard[] = [
  {
    type: 'blog.quote',
    name: 'Pull quote',
    piece: 'blog',
    version: 1,
    live: 0,
    drafts: 1,
    sample: 'quote',
  },
  {
    type: 'blog.related',
    name: 'Related posts',
    piece: 'blog',
    version: 1,
    live: 0,
    drafts: 0,
    sample: 'related',
  },
];

/** Callout's next version, on the change's branch, and what the deploy check finds. */
export * from './content-p3-data-more.ts';
