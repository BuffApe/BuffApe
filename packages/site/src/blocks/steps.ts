// Steps: a title and up to six numbered steps, side by side on a wide screen and stacked on a
// phone. The numbers are drawn in the reader's language; the list says the order itself.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { box, head, line, siteBlock, text } from './parts.ts';

export const steps = siteBlock({
  name: 'steps',
  settings: z
    .object({
      title: text(200),
      items: z
        .array(z.object({ title: line(100), text: text(300) }).strict())
        .min(1)
        .max(6),
    })
    .strict(),
  render: (s, { locale }) => {
    const number = new Intl.NumberFormat(locale);
    const items = s.items.map(
      (step, i) =>
        html`<li><span class="st-step-n" aria-hidden="true">${number.format(i + 1)}</span><span class="st-step-words"><h3 translate="no">${step.title}</h3>${step.text ? html`<p translate="no">${step.text}</p>` : ''}</span></li>`,
    );
    return box(
      'steps',
      html`${head(s.title)}<ol class="st-step-list" style="--st-steps:${String(s.items.length)}">${items}</ol>`,
    );
  },
});
