// Draft P1: Content's admin screens (a kind's list, the block editor, history, media, navigation)
// as scenes on sample data, each at the admin's width and a phone's. Gates CT10 to CT13.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  docs,
  footerLinks,
  installBody,
  languages,
  media,
  navPages,
  oldBody,
  refusedBody,
  topLinks,
  versions,
  zone,
} from './content-p1-data.ts';
import type { EditorMoment } from './content-p1-editor.tsx';

type Scene = SceneInput<{ admin: typeof admin }>;
type Drawn = Omit<Scene, 'key' | 'title' | 'surface' | 'group' | 'frame'>;

const editor = (moment: EditorMoment) => ({
  view: 'ContentP1' as const,
  props: {
    screen: 'editor' as const,
    moment,
    title: 'Install the CLI',
    path: '/docs/install-the-cli',
    blocks: moment === 'refused-block' ? refusedBody : installBody,
    saved: '2026-12-09T09:05:00Z',
    now: '2026-12-09T09:08:00Z',
    media,
    zone,
  },
});

const drawn: [string, string, Drawn][] = [
  ['list', 'Docs: the list', { view: 'ContentP1', props: { screen: 'list', docs } }],
  ['editor-empty', 'Editor: a new doc', editor('empty')],
  ['editor', 'Editor: editing, a callout selected', editor('editing')],
  ['picker', 'Editor: the block picker after “/”', editor('picker')],
  [
    'refused-block',
    'Editor: publish refused, a block not in this release',
    editor('refused-block'),
  ],
  ['refused-setting', 'Editor: publish refused, a setting not valid', editor('refused-setting')],
  ['schedule', 'Editor: schedule', editor('schedule')],
  ['writer', 'Editor: a writer sees “Ask an editor to publish”', editor('writer')],
  ['ask-editor', 'Editor: a writer asks an editor, with a note', editor('ask-editor')],
  [
    'history',
    'History: version 3 shown; restoring replaces the current draft',
    {
      view: 'ContentP1',
      props: {
        screen: 'history',
        title: 'Install the CLI',
        versions,
        selected: 3,
        body: oldBody,
      },
    },
  ],
  ['media', 'Media: the library', { view: 'ContentP1', props: { screen: 'media', media } }],
  ['media-picker', 'Media: the picker from an image block', editor('media-picker')],
  [
    'nav',
    'Navigation: top bar and footer, one link renamed',
    {
      view: 'ContentP1',
      props: {
        screen: 'nav',
        languages,
        language: 'en',
        top: topLinks,
        footer: footerLinks,
        renaming: 'n2',
      },
    },
  ],
  [
    'nav-add',
    'Navigation: adding a link to a page',
    {
      view: 'ContentP1',
      props: {
        screen: 'nav',
        languages,
        language: 'en',
        top: topLinks,
        footer: footerLinks,
        adding: 'page',
        pages: navPages,
      },
    },
  ],
  [
    'nav-add-address',
    'Navigation: adding a link to an address',
    {
      view: 'ContentP1',
      props: {
        screen: 'nav',
        languages,
        language: 'en',
        top: topLinks,
        footer: footerLinks,
        adding: 'address',
        pages: navPages,
      },
    },
  ],
  [
    'nav-empty',
    'Navigation: a language with no menus yet, nothing changed',
    {
      view: 'ContentP1',
      props: { screen: 'nav', languages, language: 'en', top: [], footer: [], unchanged: true },
    },
  ],
  [
    'nav-es',
    'Navigation: Español has no menu yet and uses the English one',
    {
      view: 'ContentP1',
      props: {
        screen: 'nav',
        languages,
        language: 'es',
        top: topLinks,
        footer: footerLinks,
        fallback: 'en',
      },
    },
  ],
];

export const contentP1Scenes: Scene[] = drawn.flatMap(([key, title, scene]) =>
  (['admin', 'phone'] as const).map(
    (frame) =>
      ({
        ...scene,
        // At a phone's width the editor opens settings under their block and the picker as a sheet.
        ...(frame === 'phone' && (scene.props as { screen?: string }).screen === 'editor'
          ? { props: { ...(scene.props as object), phone: true } }
          : {}),
        key: `content-p1-${key}${frame === 'phone' ? '-phone' : ''}`,
        title: `${title}${frame === 'phone' ? ' · phone' : ''}`,
        surface: 'admin',
        group: 'Content P1',
        frame,
      }) as Scene,
  ),
);
