// Features: a title, a line, and up to twelve short points, each with an optional icon. Three
// across (two when there are four), one on a phone.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { FEATURE_ICONS, icon } from './icons.ts';
import { box, head, line, siteBlock, text } from './parts.ts';

export const features = siteBlock({
  name: 'features',
  settings: z
    .object({
      title: text(200),
      text: text(500),
      items: z
        .array(
          z
            .object({ icon: z.enum(FEATURE_ICONS).optional(), title: line(100), text: text(300) })
            .strict(),
        )
        .min(1)
        .max(12),
    })
    .strict(),
  render: (s) => {
    const columns = s.items.length === 4 ? 2 : Math.min(s.items.length, 3);
    const items = s.items.map(
      (item) =>
        html`<li class="st-feature">${item.icon ? html`<span class="st-feature-icon">${icon(item.icon)}</span>` : ''}<h3 translate="no">${item.title}</h3>${item.text ? html`<p translate="no">${item.text}</p>` : ''}</li>`,
    );
    return box(
      'features',
      html`${head(s.title, s.text)}<ul class="st-grid st-cols-${String(columns)}" role="list">${items}</ul>`,
    );
  },
});
