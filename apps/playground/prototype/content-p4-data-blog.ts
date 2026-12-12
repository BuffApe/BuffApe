// Draft P4's blog: posts, topics and authors (made up). A post without `cover` gets one drawn
// from the theme; its `look` picks one of three drawings, from its path when built.
import type { Block } from './content-p2-data.ts';
import { post as p2Post } from './content-p2-data-site.ts';
import type { Picture } from './content-p4-data.ts';

export interface Author {
  id: string;
  name: string;
  role: string;
  bio: string;
  path: string;
}
export interface Topic {
  id: string;
  label: string;
  path: string;
}
export interface PostCard {
  id: string;
  title: string;
  summary: string;
  path: string;
  author: string;
  date: string;
  minutes: number;
  topics: readonly string[];
  cover?: Picture;
  look: 0 | 1 | 2;
}
export interface FullPost extends PostCard {
  body: readonly Block[];
}

export const blog = {
  title: 'Blog',
  intro: 'Notes from the team: what we ship, how we build it, and how teams use it.',
};

export const authors: readonly Author[] = [
  {
    id: 'a1',
    name: 'Lena Okafor',
    role: 'Engineer',
    bio: 'Lena works on sync and storage. Before Mossgate she built tools for film studios.',
    path: '/blog/authors/lena-okafor',
  },
  {
    id: 'a2',
    name: 'Ada Lindqvist',
    role: 'Founder',
    bio: 'Ada started Mossgate in a shared studio in 2021.',
    path: '/blog/authors/ada-lindqvist',
  },
  {
    id: 'a3',
    name: 'Jun Park',
    role: 'Design',
    bio: 'Jun designs the app and writes about the details.',
    path: '/blog/authors/jun-park',
  },
];
export const authorOf = (id: string) => authors.find((a) => a.id === id) ?? (authors[0] as Author);

export const topics: readonly Topic[] = [
  { id: 't1', label: 'Engineering', path: '/blog/topics/engineering' },
  { id: 't2', label: 'Releases', path: '/blog/topics/releases' },
  { id: 't3', label: 'Guides', path: '/blog/topics/guides' },
  { id: 't4', label: 'Company', path: '/blog/topics/company' },
];

export const posts: readonly PostCard[] = [
  {
    id: 'p1',
    title: p2Post.title,
    summary: p2Post.summary,
    path: '/blog/faster-sync',
    author: 'a1',
    date: '2026-12-01T09:00:00Z',
    minutes: 6,
    topics: ['Engineering', 'Releases'],
    cover: { alt: 'Rolling hills at dawn', scene: 'hills' },
    look: 0,
  },
  {
    id: 'p2',
    title: 'Five ways teams use shared spaces',
    summary: 'From release notes to onboarding, what we learned from a year of spaces.',
    path: '/blog/five-ways',
    author: 'a3',
    date: '2026-11-18T09:00:00Z',
    minutes: 4,
    topics: ['Guides'],
    cover: { alt: 'A board of notes', scene: 'board' },
    look: 1,
  },
  {
    id: 'p3',
    title: 'Mossgate 3.2 is out',
    summary: 'Faster sync, a new export, and twelve small fixes.',
    path: '/blog/3-2',
    author: 'a1',
    date: '2026-11-04T09:00:00Z',
    minutes: 3,
    topics: ['Releases'],
    look: 2,
  },
  {
    id: 'p4',
    title: 'Why we still answer every email',
    summary: 'Support is how we learn. Here is how a team of nine keeps up.',
    path: '/blog/every-email',
    author: 'a2',
    date: '2026-10-21T09:00:00Z',
    minutes: 5,
    topics: ['Company'],
    look: 0,
  },
  {
    id: 'p5',
    title: 'Designing a quiet notification',
    summary: 'One dot, no sound, and nothing that counts up.',
    path: '/blog/quiet-notification',
    author: 'a3',
    date: '2026-10-07T09:00:00Z',
    minutes: 7,
    topics: ['Engineering'],
    look: 1,
  },
  {
    id: 'p6',
    title: 'Moving a team of forty in a day',
    summary: 'A checklist from a studio that switched on a Friday.',
    path: '/blog/forty-in-a-day',
    author: 'a2',
    date: '2026-09-23T09:00:00Z',
    minutes: 4,
    topics: ['Guides'],
    cover: { alt: 'A laptop on a desk', scene: 'desk' },
    look: 2,
  },
];

const body = p2Post.body;

/** The post with a cover picture, and the one without (the theme draws its cover). */
export const withCover: FullPost = { ...(posts[0] as PostCard), body };
export const withoutCover: FullPost = {
  ...(posts[2] as PostCard),
  body: [
    {
      id: 'b1',
      type: 'paragraph',
      text: 'Mossgate 3.2 is ready on every computer. Update the app, or wait for it to update itself tonight.',
    },
    { id: 'b2', type: 'heading', text: 'What’s new' },
    {
      id: 'b3',
      type: 'list',
      items: ['Sync sends only what changed.', 'Export a whole space as a zip.', 'Twelve fixes.'],
    },
    { id: 'b4', type: 'paragraph', text: 'Thank you to everyone who sent a bug report.' },
  ],
};
/** The post before this one (older), as "Next post" offers it. */
export const nextOf = (p: PostCard) =>
  posts[posts.findIndex((x) => x.id === p.id) + 1] ?? (posts[0] as PostCard);
