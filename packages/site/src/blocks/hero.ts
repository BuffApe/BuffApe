// The hero: the page's title (its `h1` when it opens the page, else an `h2`), a line, up to two
// buttons and an optional picture. With a picture the words sit beside it on a wide screen and
// above it on a phone; without one they are centered and larger (P4's two heroes).
import { html, trusted } from '@buffcore/publish';
import { z } from 'zod';
import { box, button, line, link, picture, siteBlock, text, upload } from './parts.ts';

export const hero = siteBlock({
  name: 'hero',
  settings: z
    .object({
      title: line(200),
      text: text(500),
      primaryLabel: text(60),
      primaryLink: link.optional(),
      secondaryLabel: text(60),
      secondaryLink: link.optional(),
      image: upload.optional(),
      imageAlt: text(500),
    })
    .strict(),
  uploads: ['image'],
  render: (s, context) => {
    const shown = picture(context, s.image, s.imageAlt, 'photo');
    const buttons = html`${button(s.primaryLabel, s.primaryLink, 'primary')}${button(s.secondaryLabel, s.secondaryLink, 'secondary')}`;
    // The page's title only when it opens the page; a later hero is a section's heading.
    const tag = trusted(context.index === 0 ? 'h1' : 'h2');
    const words = html`<div class="st-hero-words"><${tag} translate="no">${s.title}</${tag}>${s.text ? html`<p translate="no">${s.text}</p>` : ''}${buttons.html ? html`<div class="st-buttons">${buttons}</div>` : ''}</div>`;
    return box(shown ? 'hero st-split' : 'hero st-centered', html`${words}${shown}`);
  },
});
