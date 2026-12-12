// Draft P2: Content's public pages (the docs, a blog post, a site page, search, the copy menu,
// the frame's parts and "not found") as scenes on sample data, each at 1440 and at a phone's 390.
// Drawn in the product's own theme, signed out. Gates CT19 and CT22 to CT25.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { installPage, partsPage, sidebar } from './content-p2-data.ts';

type Scene = SceneInput<{ admin: typeof admin }>;
type Drawn = Omit<Scene, 'key' | 'title' | 'surface' | 'group' | 'frame'>;

const links = sidebar.flatMap((g) => g.links);
const at = (id: string) => links.find((l) => l.id === id);

const docs = (more: object = {}) => ({
  view: 'ContentP2' as const,
  props: {
    screen: 'docs' as const,
    page: installPage,
    current: 'd2',
    prev: at('d1'),
    next: at('d3'),
    language: 'en',
    ...more,
  },
});

const drawn: [string, string, Drawn][] = [
  ['docs', 'Docs: a page, with the sidebar and “On this page”', docs()],
  [
    'docs-components',
    'Docs: every component on one page',
    docs({ page: partsPage, current: 'd7', prev: at('d6'), next: undefined }),
  ],
  ['post', 'Blog: a post', { view: 'ContentP2', props: { screen: 'post', language: 'en' } }],
  [
    'page',
    'Site: a landing page, with the announcement bar',
    { view: 'ContentP2', props: { screen: 'page', language: 'en', banner: true } },
  ],
  ['search', 'Docs: Ctrl K search, results for “webhook”', docs({ open: 'search' })],
  ['copy-page', 'Docs: the “Copy page” menu', docs({ open: 'copy' })],
  [
    'frame',
    'The frame’s parts, one by one',
    { view: 'ContentP2', props: { screen: 'show', language: 'en' } },
  ],
  [
    'missing',
    'Not found: the 404 page, with search',
    { view: 'ContentP2', props: { screen: 'missing', language: 'en' } },
  ],
  [
    'missing-translation',
    'Español asked, not translated: the English page, with a note',
    docs({ language: 'es', fallback: true }),
  ],
];

export const contentP2Scenes: Scene[] = drawn.flatMap(([key, title, scene]) =>
  (['desktop', 'phone'] as const).map(
    (frame) =>
      ({
        ...scene,
        props: { ...(scene.props as object), phone: frame === 'phone' },
        key: `content-p2-${key}${frame === 'phone' ? '-phone' : ''}`,
        title: `${title}${frame === 'phone' ? ' · phone' : ''}`,
        surface: 'admin',
        group: 'Content P2',
        frame,
      }) as Scene,
  ),
);
