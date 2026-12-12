// Draft P1's sample data: a made-up product's docs, its people, media and menus. Sample only:
// these records are the content a product owner writes, so views mark them `translate="no"`.

export type DocStatus = 'draft' | 'scheduled' | 'published';

export interface DocRow {
  id: string;
  title: string;
  path: string;
  status: DocStatus;
  /** Published, with a newer draft not live yet. */
  changed?: boolean;
  /** When it goes live (scheduled only). */
  at?: string;
  updated: string;
  by: string;
}

export const docs: readonly DocRow[] = [
  {
    id: 'd1',
    title: 'Getting started',
    path: '/docs/getting-started',
    status: 'published',
    updated: '2026-12-08T16:20:00Z',
    by: 'Ana Ruiz',
  },
  {
    id: 'd2',
    title: 'Install the CLI',
    path: '/docs/install-the-cli',
    status: 'published',
    changed: true,
    updated: '2026-12-09T09:05:00Z',
    by: 'Sam Okafor',
  },
  {
    id: 'd3',
    title: 'Invite your team',
    path: '/docs/invite-your-team',
    status: 'scheduled',
    at: '2026-12-15T08:00:00Z',
    updated: '2026-12-07T11:40:00Z',
    by: 'Ana Ruiz',
  },
  {
    id: 'd4',
    title: 'Webhooks',
    path: '/docs/guides/webhooks',
    status: 'draft',
    updated: '2026-12-06T14:12:00Z',
    by: 'Lee Chen',
  },
  {
    id: 'd5',
    title: 'Keyboard shortcuts',
    path: '/docs/keyboard-shortcuts',
    status: 'published',
    updated: '2026-11-28T10:00:00Z',
    by: 'Sam Okafor',
  },
  {
    id: 'd6',
    title: 'Export your data',
    path: '/docs/export-your-data',
    status: 'draft',
    updated: '2026-11-25T17:30:00Z',
    by: 'Lee Chen',
  },
];

/** A block as drawn: its type and the few settings the drawing shows. */
export type DrawnBlock =
  | { id: string; type: 'heading'; text: string }
  | { id: string; type: 'paragraph'; text: string }
  | { id: string; type: 'callout'; tone: 'info' | 'tip' | 'warning'; title: string; text: string }
  | { id: string; type: 'code'; language: string; text: string }
  | { id: string; type: 'image'; file: string; alt: string }
  /** A block the running release doesn't have (`unknown_type`). */
  | { id: string; type: 'missing'; name: string };

export const installBody: readonly DrawnBlock[] = [
  { id: 'b1', type: 'heading', text: 'Install the CLI' },
  {
    id: 'b2',
    type: 'paragraph',
    text: 'The CLI runs on macOS, Windows and Linux. You need Node 22 or newer.',
  },
  {
    id: 'b3',
    type: 'callout',
    tone: 'tip',
    title: 'Already installed?',
    text: 'Run the update command instead. Your settings stay as they are.',
  },
  { id: 'b4', type: 'code', language: 'Shell', text: 'npm install --global mossgate-cli' },
  { id: 'b5', type: 'image', file: 'cli-first-run.png', alt: 'The CLI after its first run' },
];

/** The same doc with a block the release lacks, before the image. */
export const refusedBody: readonly DrawnBlock[] = [
  ...installBody.slice(0, 4),
  { id: 'b6', type: 'missing', name: 'Pricing table' },
  ...installBody.slice(4),
];

/** An older version, for history's read-only preview. */
export const oldBody: readonly DrawnBlock[] = [
  { id: 'b1', type: 'heading', text: 'Install the CLI' },
  { id: 'b2', type: 'paragraph', text: 'The CLI runs on macOS and Linux. You need Node 20.' },
  { id: 'b4', type: 'code', language: 'Shell', text: 'npm install --global mossgate-cli' },
];

export interface VersionRow {
  no: number;
  by: string;
  at: string;
  /** What this version is now. */
  state: 'draft' | 'live' | 'earlier';
}

export const versions: readonly VersionRow[] = [
  { no: 5, by: 'Sam Okafor', at: '2026-12-09T09:05:00Z', state: 'draft' },
  { no: 4, by: 'Ana Ruiz', at: '2026-12-02T15:30:00Z', state: 'live' },
  { no: 3, by: 'Sam Okafor', at: '2026-11-20T10:10:00Z', state: 'earlier' },
  { no: 2, by: 'Lee Chen', at: '2026-11-12T13:45:00Z', state: 'earlier' },
  { no: 1, by: 'Ana Ruiz', at: '2026-11-03T09:00:00Z', state: 'earlier' },
];

export interface MediaRow {
  id: string;
  file: string;
  /** Empty: no alt text yet. */
  alt: string;
  usedBy: number;
}

export const media: readonly MediaRow[] = [
  { id: 'm1', file: 'cli-first-run.png', alt: 'The CLI after its first run', usedBy: 2 },
  { id: 'm2', file: 'team-invite.png', alt: '', usedBy: 1 },
  { id: 'm3', file: 'dashboard-dark.png', alt: 'The dashboard in dark mode', usedBy: 4 },
  { id: 'm4', file: 'webhook-flow.svg', alt: '', usedBy: 0 },
  { id: 'm5', file: 'export-menu.png', alt: 'The export menu, open', usedBy: 1 },
  { id: 'm6', file: 'logo-mark.svg', alt: 'Mossgate logo', usedBy: 7 },
  { id: 'm7', file: 'shortcuts-sheet.png', alt: '', usedBy: 0 },
  { id: 'm8', file: 'billing-page.png', alt: 'The billing page', usedBy: 1 },
];

export interface NavLink {
  id: string;
  name: string;
  /** A record's path (follows renames) or an outside address. */
  to: string;
}

export const topLinks: readonly NavLink[] = [
  { id: 'n1', name: 'Docs', to: '/docs/getting-started' },
  { id: 'n2', name: 'Guides', to: '/docs/guides/webhooks' },
  { id: 'n3', name: 'Blog', to: '/blog' },
  { id: 'n4', name: 'Pricing', to: '/pricing' },
];

export const footerLinks: readonly NavLink[] = [
  { id: 'f1', name: 'Status', to: 'https://status.example.com' },
  { id: 'f2', name: 'Privacy', to: '/privacy' },
  { id: 'f3', name: 'Terms', to: '/terms' },
];

/** The pages a new link can lead to, in the sheet that adds one. */
export const navPages = [
  { id: 'p1', title: 'Getting started', path: '/docs/getting-started' },
  { id: 'p2', title: 'Changelog', path: '/changelog' },
  { id: 'p3', title: 'Pricing', path: '/pricing' },
] as const;

export const languages = ['en', 'es'] as const;

/** The person's own time zone, for the schedule sheet. */
export const zone = 'Europe/Madrid';
