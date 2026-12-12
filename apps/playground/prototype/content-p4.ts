// Draft P4: Content's site and blog (the four site templates, the site sections one by one, the
// blog index, an author, a post with and without a cover picture, and a home and a post right to
// left) as scenes on sample data, each at 1440 and at a phone's 390. Drawn in P2's frame and the
// product's own theme, signed out. Gates CT15 and CT17.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';

type Scene = SceneInput<{ admin: typeof admin }>;
type Props = Record<string, unknown>;

const site = (template: string): Props => ({ screen: 'site', template, language: 'en' });
const post = (kind: string): Props => ({ screen: 'post', post: kind, language: 'en' });

const drawn: [string, string, Props][] = [
  ['home', 'Site: the home template', site('home')],
  ['landing', 'Site: a campaign page, one call to action', site('landing')],
  ['about', 'Site: the about template', site('about')],
  ['pricing', 'Site: the pricing template, plans and comparison', site('pricing')],
  ['sections', 'Site sections: hero, features, steps, plans', { screen: 'show', part: 'a' }],
  ['sections-more', 'Site sections: quote, FAQ, cards, band', { screen: 'show', part: 'b' }],
  ['blog', 'Blog: the index, page 1 of 3', { screen: 'blog', language: 'en' }],
  ['author', 'Blog: an author’s page', { screen: 'blog', language: 'en', author: 'a3' }],
  ['post', 'Blog: a post with a cover picture', post('cover')],
  ['post-plain', 'Blog: a post without a picture, the theme draws its cover', post('plain')],
  ['home-ar', 'Right to left: the home template in Arabic', site('home-ar')],
  ['post-ar', 'Right to left: a post in Arabic', post('ar')],
];

export const contentP4Scenes: Scene[] = drawn.flatMap(([key, title, props]) =>
  (['desktop', 'phone'] as const).map(
    (frame) =>
      ({
        view: 'ContentP4',
        props: { ...props, phone: frame === 'phone' },
        key: `content-p4-${key}${frame === 'phone' ? '-phone' : ''}`,
        title: `${title}${frame === 'phone' ? ' · phone' : ''}`,
        surface: 'admin',
        group: 'Content P4',
        frame,
      }) as Scene,
  ),
);
