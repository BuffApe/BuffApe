// Draft P2's sample content: a made-up product's docs, blog and site (Mossgate, as in draft P1).
// All of it is what a product's owner writes, so it is shown as written, never translated.
import type { IconName } from '../../../packages/admin-shell/src/components/icons.ts';

export interface Link {
  id: string;
  label: string;
  path: string;
}
export interface Group {
  id: string;
  label: string;
  links: readonly Link[];
}
export interface Heading {
  id: string;
  text: string;
}

export type Block =
  | { id: string; type: 'heading'; text: string }
  | { id: string; type: 'paragraph'; text: string }
  | { id: string; type: 'list'; items: readonly string[] }
  | { id: string; type: 'quote'; text: string }
  | { id: string; type: 'callout'; tone: 'note' | 'tip' | 'warning'; text: string }
  | { id: string; type: 'code'; file: string; text: string }
  | { id: string; type: 'steps'; steps: readonly { title: string; text: string }[] }
  | { id: string; type: 'tabs'; tabs: readonly { label: string; text: string }[] }
  | { id: string; type: 'cards'; cards: readonly { icon: IconName; title: string; text: string }[] }
  | { id: string; type: 'accordion'; items: readonly { title: string; text: string }[] }
  | { id: string; type: 'codegroup'; files: readonly { label: string; text: string }[] }
  | { id: string; type: 'image'; alt: string; caption: string };

export interface DocPage {
  group: string;
  title: string;
  summary: string;
  path: string;
  updated: string;
  body: readonly Block[];
}

export const product = 'Mossgate';
export const copyright = '© 2026 Mossgate';
export const banner = { text: 'Mossgate 3.2 is out, with faster sync.', link: 'See what’s new' };

export const docTabs: readonly Link[] = [
  { id: 't1', label: 'Guides', path: '/docs' },
  { id: 't2', label: 'API', path: '/docs/api' },
  { id: 't3', label: 'Changelog', path: '/docs/changelog' },
];
export const siteLinks: readonly Link[] = [
  { id: 's1', label: 'Product', path: '/product' },
  { id: 's2', label: 'Pricing', path: '/pricing' },
  { id: 's3', label: 'Docs', path: '/docs' },
  { id: 's4', label: 'Blog', path: '/blog' },
];
export const footerLinks: readonly Link[] = [
  { id: 'f1', label: 'Status', path: '/status' },
  { id: 'f2', label: 'Privacy', path: '/privacy' },
  { id: 'f3', label: 'Terms', path: '/terms' },
  { id: 'f4', label: 'Contact', path: '/contact' },
];

export const sidebar: readonly Group[] = [
  {
    id: 'g1',
    label: 'Get started',
    links: [
      { id: 'd1', label: 'Getting started', path: '/docs/getting-started' },
      { id: 'd2', label: 'Install the CLI', path: '/docs/install-the-cli' },
      { id: 'd3', label: 'Invite your team', path: '/docs/invite-your-team' },
    ],
  },
  {
    id: 'g2',
    label: 'Connect',
    links: [
      { id: 'd4', label: 'Webhooks', path: '/docs/webhooks' },
      { id: 'd5', label: 'Export your data', path: '/docs/export-your-data' },
    ],
  },
  {
    id: 'g3',
    label: 'Reference',
    links: [
      { id: 'd6', label: 'Keyboard shortcuts', path: '/docs/keyboard-shortcuts' },
      { id: 'd7', label: 'Page parts', path: '/docs/page-parts' },
    ],
  },
];

export const installPage: DocPage = {
  group: 'Get started',
  title: 'Install the CLI',
  summary: 'Set up the Mossgate CLI on your computer in about two minutes.',
  path: '/docs/install-the-cli',
  updated: '2026-12-02T10:00:00Z',
  body: [
    {
      id: 'b1',
      type: 'paragraph',
      text: 'The CLI runs on macOS, Windows and Linux. You need Node 22 or newer.',
    },
    { id: 'requirements', type: 'heading', text: 'Before you start' },
    {
      id: 'b3',
      type: 'list',
      items: ['A Mossgate account', 'Node 22 or newer', 'A terminal you are comfortable in'],
    },
    { id: 'install', type: 'heading', text: 'Install' },
    { id: 'b5', type: 'code', file: 'Terminal', text: 'npm install --global mossgate-cli' },
    {
      id: 'b6',
      type: 'callout',
      tone: 'tip',
      text: 'Already installed? Run the update command instead. Your settings stay as they are.',
    },
    { id: 'sign-in', type: 'heading', text: 'Sign in' },
    {
      id: 'b8',
      type: 'paragraph',
      text: 'Run mossgate login. A browser tab opens; approve it there and come back to the terminal.',
    },
    { id: 'b9', type: 'code', file: 'Terminal', text: 'mossgate login' },
    { id: 'next', type: 'heading', text: 'What’s next' },
    {
      id: 'b11',
      type: 'paragraph',
      text: 'Invite your team, then connect a webhook so Mossgate can tell your other tools when work changes.',
    },
  ],
};

export const partsPage: DocPage = {
  group: 'Reference',
  title: 'Page parts',
  summary: 'Every part a docs page can use, on one page.',
  path: '/docs/page-parts',
  updated: '2026-12-05T10:00:00Z',
  body: [
    { id: 'callouts', type: 'heading', text: 'Callouts' },
    { id: 'c1', type: 'callout', tone: 'note', text: 'Sync runs every five minutes.' },
    { id: 'c2', type: 'callout', tone: 'tip', text: 'Press Ctrl K anywhere to search.' },
    { id: 'c3', type: 'callout', tone: 'warning', text: 'Deleting a space can’t be undone.' },
    { id: 'steps', type: 'heading', text: 'Steps' },
    {
      id: 'c4',
      type: 'steps',
      steps: [
        { title: 'Create a space', text: 'Give it a name your team will recognise.' },
        { title: 'Add a source', text: 'Connect a folder, a repository or an inbox.' },
        { title: 'Invite people', text: 'They get an email with a link to join.' },
      ],
    },
    { id: 'tabs', type: 'heading', text: 'Tabs' },
    {
      id: 'c5',
      type: 'tabs',
      tabs: [
        { label: 'macOS', text: 'Open Terminal from Applications › Utilities.' },
        { label: 'Windows', text: 'Open PowerShell from the Start menu.' },
        { label: 'Linux', text: 'Open your usual terminal.' },
      ],
    },
    { id: 'cards', type: 'heading', text: 'Cards' },
    {
      id: 'c6',
      type: 'cards',
      cards: [
        { icon: 'book-open', title: 'Guides', text: 'Step by step, from the first install.' },
        { icon: 'wrench', title: 'API', text: 'Every endpoint, with examples.' },
        { icon: 'refresh-cw', title: 'Changelog', text: 'What changed in each release.' },
      ],
    },
    { id: 'accordion', type: 'heading', text: 'Accordion' },
    {
      id: 'c7',
      type: 'accordion',
      items: [
        { title: 'Is there a free plan?', text: 'Yes, for up to three people and one space.' },
        { title: 'Can I export my data?', text: 'Yes, any time.' },
        { title: 'Where is my data kept?', text: 'In the region you pick.' },
      ],
    },
    { id: 'code', type: 'heading', text: 'Code group' },
    {
      id: 'c8',
      type: 'codegroup',
      files: [
        { label: 'npm', text: 'npm install --global mossgate-cli' },
        { label: 'pnpm', text: 'pnpm add --global mossgate-cli' },
        { label: 'Homebrew', text: 'brew install mossgate' },
      ],
    },
    { id: 'image', type: 'heading', text: 'Image' },
    {
      id: 'c9',
      type: 'image',
      alt: 'The Mossgate dashboard with three spaces',
      caption: 'The dashboard, with three spaces and their last sync.',
    },
  ],
};

export const headingsOf = (page: DocPage): Heading[] =>
  page.body.flatMap((b) => (b.type === 'heading' ? [{ id: b.id, text: b.text }] : []));
