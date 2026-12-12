// Draft P2's sample blog post, site page and search results (Mossgate, made up).
import type { IconName } from '../../../packages/admin-shell/src/components/icons.ts';
import type { Block } from './content-p2-data.ts';

export interface Post {
  title: string;
  summary: string;
  author: string;
  role: string;
  date: string;
  minutes: number;
  topics: readonly string[];
  body: readonly Block[];
  next: { title: string; summary: string; date: string };
}

export const post: Post = {
  title: 'How we made sync three times faster',
  summary: 'Smaller changes, sent sooner, and one less round trip.',
  author: 'Lena Okafor',
  role: 'Engineer',
  date: '2026-12-01T09:00:00Z',
  minutes: 6,
  topics: ['Engineering', 'Releases'],
  body: [
    {
      id: 'p1',
      type: 'paragraph',
      text: 'Until this month, Mossgate sent a whole file every time it changed. On a big space that meant waiting, sometimes for a minute or more.',
    },
    { id: 'p2', type: 'heading', text: 'Send only what changed' },
    {
      id: 'p3',
      type: 'paragraph',
      text: 'Sync now sends the parts of a file that changed, and nothing else. A typical change is a few hundred bytes.',
    },
    {
      id: 'p4',
      type: 'quote',
      text: 'The fastest request is the one you never have to make.',
    },
    { id: 'p5', type: 'heading', text: 'What you need to do' },
    {
      id: 'p6',
      type: 'paragraph',
      text: 'Nothing. Update the CLI and your spaces use the new sync the next time they run.',
    },
  ],
  next: {
    title: 'Five ways teams use shared spaces',
    summary: 'From release notes to onboarding, what we learned from a year of spaces.',
    date: '2026-11-18T09:00:00Z',
  },
};

export interface SitePage {
  hero: { title: string; text: string; primary: string; secondary: string };
  features: readonly { icon: IconName; title: string; text: string }[];
  quote: { text: string; name: string; role: string };
  cta: { title: string; text: string; button: string };
}

export const sitePage: SitePage = {
  hero: {
    title: 'Your team’s work, in sync',
    text: 'Mossgate keeps files, notes and decisions in one shared space, on every computer.',
    primary: 'Start free',
    secondary: 'Read the docs',
  },
  features: [
    {
      icon: 'refresh-cw',
      title: 'Always up to date',
      text: 'Changes reach everyone in seconds.',
    },
    {
      icon: 'lock',
      title: 'Private by default',
      text: 'Only the people you invite can see a space.',
    },
    {
      icon: 'download',
      title: 'Yours to keep',
      text: 'Export everything, any time, in plain files.',
    },
  ],
  quote: {
    text: 'We stopped asking “which version is this?” The week we switched, it just went away.',
    name: 'Tomás Reyes',
    role: 'Studio lead, Fernhill',
  },
  cta: {
    title: 'Try it with your team',
    text: 'Free for up to three people. No card needed.',
    button: 'Start free',
  },
};

/** A piece of a search result: matched words are highlighted. */
export type Snippet = readonly (string | { match: string })[];
export interface SearchGroup {
  id: string;
  section: string;
  results: readonly { id: string; title: Snippet; text: Snippet; path: string }[];
}

export const searchQuery = 'webhook';
export const searchGroups: readonly SearchGroup[] = [
  {
    id: 'guides',
    section: 'Guides',
    results: [
      {
        id: 'r1',
        title: [{ match: 'Webhook' }, 's'],
        text: ['A ', { match: 'webhook' }, ' tells your other tools when work changes.'],
        path: '/docs/webhooks',
      },
      {
        id: 'r2',
        title: ['Install the CLI'],
        text: ['…then connect a ', { match: 'webhook' }, ' so Mossgate can tell your tools…'],
        path: '/docs/install-the-cli',
      },
    ],
  },
  {
    id: 'api',
    section: 'API',
    results: [
      {
        id: 'r3',
        title: ['Create a ', { match: 'webhook' }],
        text: ['POST /v1/', { match: 'webhook' }, 's with the address to call.'],
        path: '/docs/api/create-a-webhook',
      },
    ],
  },
  {
    id: 'changelog',
    section: 'Changelog',
    results: [
      {
        id: 'r4',
        title: ['3.1: ', { match: 'webhook' }, ' retries'],
        text: ['A failed ', { match: 'webhook' }, ' is tried again for a day.'],
        path: '/docs/changelog/3-1',
      },
    ],
  },
];
