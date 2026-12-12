// An accordion: questions and answers that open in place, each a `<details>` (no script), its
// answer in Markdown. An item may start open.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { icon } from './icons.ts';
import { docsBlock, line, rich, richText } from './parts.ts';

export const accordion = docsBlock({
  name: 'accordion',
  settings: z
    .object({
      items: z
        .array(
          z
            .object({ title: line(200), text: richText(), open: z.boolean().default(false) })
            .strict(),
        )
        .min(1)
        .max(30),
    })
    .strict(),
  render: (settings) =>
    html`<div class="dc-accordion">${settings.items.map(
      (item) =>
        html`<details${item.open ? html` open` : ''}><summary><span translate="no">${item.title}</span>${icon('chevron-down', 'sm')}</summary>${rich(item.text)}</details>`,
    )}</div>`,
});
