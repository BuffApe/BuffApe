// Draft P3: the studio's Content place (no pieces yet, adding Blog, the pieces, a kind and its
// fields, blocks with how many live records use each, a block's change and the deploy check,
// templates as page previews) and the console's one-time starter notice, as scenes on sample
// data, each at 1440 and at a phone's 390, plus one right to left. Gates CT14.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { talk } from './content-p3-data.ts';
import type { P3Screen } from './content-p3-view.tsx';
import { studioLater } from './studio-later-sample.ts';

type Scene = SceneInput<{ admin: typeof admin }>;

/** What the pages show as data travels in the props, so the snapshot's check knows it as data. */
const data = { product: studioLater.product.name, talk };

const drawn: [string, string, P3Screen][] = [
  ['empty', 'Content: no pieces yet, four to add', 'empty'],
  ['add', 'Content: adding Blog, what it brings and the command it runs', 'add'],
  ['pieces', 'Content: the pieces, with kinds, blocks and templates', 'pieces'],
  ['kind', 'Content: the Post kind, its fields, path, listing and roles', 'kind'],
  ['blocks', 'Content: Docs’ blocks with sample content and live usage', 'blocks'],
  ['blocks-blog', 'Content: Blog’s blocks, none used on a live page yet', 'blocks-blog'],
  ['change', 'Content: Callout version 3, every record upgrades cleanly', 'change'],
  ['change-breaks', 'Content: Callout version 3, two records would break', 'change-breaks'],
  ['templates', 'Content: templates as page previews', 'templates'],
  ['starters', 'Console: the starter drafts, said once after the first run', 'console'],
];

export const contentP3Scenes: Scene[] = [
  ...drawn.flatMap(([key, title, screen]) =>
    (['admin', 'phone'] as const).map(
      (frame) =>
        ({
          view: 'ContentP3',
          props: { screen, phone: frame === 'phone', ...data },
          key: `content-p3-${key}${frame === 'phone' ? '-phone' : ''}`,
          title: `${title}${frame === 'phone' ? ' · phone' : ''}`,
          surface: 'admin',
          group: 'Content P3',
          frame,
        }) as Scene,
    ),
  ),
  {
    view: 'ContentP3',
    props: { screen: 'blocks', rtl: true, ...data },
    key: 'content-p3-blocks-rtl',
    title: 'Content: Docs’ blocks, right to left',
    surface: 'admin',
    group: 'Content P3',
    frame: 'admin',
  } as Scene,
];
