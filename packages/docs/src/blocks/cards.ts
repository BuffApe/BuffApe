// Cards: a grid of short pointers, each a title, a line of text and an icon, and a link when it
// has a target (only what `safeHref` keeps; an unsafe one is refused on save, and drawn as a
// plain card if one ever reaches the page). Three across, one on a phone.
import { html, safeHref } from '@buffcore/publish';
import { z } from 'zod';
import { CARD_ICONS, icon } from './icons.ts';
import { docsBlock, line, link } from './parts.ts';

export const cards = docsBlock({
  name: 'cards',
  settings: z
    .object({
      cards: z
        .array(
          z
            .object({
              title: line(100),
              text: z.string().trim().max(300).default(''),
              icon: z.enum(CARD_ICONS).optional(),
              href: link.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(12),
    })
    .strict(),
  render: (settings) =>
    html`<div class="dc-cards">${settings.cards.map((card) => {
      const inner = html`${card.icon ? html`<span class="dc-card-icon">${icon(card.icon)}</span>` : ''}<span class="dc-card-title" translate="no">${card.title}</span>${card.text ? html`<span class="dc-card-text" translate="no">${card.text}</span>` : ''}`;
      const href = card.href ? safeHref(card.href) : null;
      return href
        ? html`<a class="dc-card" href="${href}">${inner}</a>`
        : html`<div class="dc-card">${inner}</div>`;
    })}</div>`,
});
