// Cards: a title and up to twelve cards that link on, each with an optional label and picture.
// Three across, one on a phone. A card whose picture has no public URL yet draws without one.
import { html, safeHref } from '@buffcore/publish';
import { z } from 'zod';
import { box, head, line, link, picture, siteBlock, text, upload } from './parts.ts';

export const cards = siteBlock({
  name: 'cards',
  settings: z
    .object({
      title: text(200),
      items: z
        .array(
          z
            .object({
              title: line(150),
              text: text(300),
              link,
              label: text(40),
              image: upload.optional(),
              imageAlt: text(300),
            })
            .strict(),
        )
        .min(1)
        .max(12),
    })
    .strict(),
  uploads: ['items.*.image'],
  render: (s, context) => {
    const items = s.items.map((card) => {
      const shown = picture(context, card.image, card.imageAlt, 'wide');
      const words = html`<span class="st-card-words">${card.label ? html`<span class="st-card-label" translate="no">${card.label}</span>` : ''}<span class="st-card-title" translate="no">${card.title}</span>${card.text ? html`<span class="st-card-text" translate="no">${card.text}</span>` : ''}</span>`;
      const href = safeHref(card.link);
      const kind = shown ? 'st-card st-card-pictured' : 'st-card';
      return href
        ? html`<li><a class="${kind}" href="${href}">${shown}${words}</a></li>`
        : html`<li><div class="${kind}">${shown}${words}</div></li>`;
    });
    return box(
      'cards',
      html`${head(s.title)}<ul class="st-grid st-cols-3" role="list">${items}</ul>`,
    );
  },
});
