// Steps: a numbered list, each step a title and its text in Markdown. The numbers are drawn in
// the reader's language; the list itself says the order to a screen reader.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { docsBlock, line, rich, richText } from './parts.ts';

export const steps = docsBlock({
  name: 'steps',
  settings: z
    .object({
      steps: z
        .array(z.object({ title: line(200), text: richText(5_000).default('') }).strict())
        .min(1)
        .max(30),
    })
    .strict(),
  render: (settings, { locale }) => {
    const number = new Intl.NumberFormat(locale);
    return html`<ol class="dc-steps" role="list">${settings.steps.map(
      (step, i) =>
        html`<li><span class="dc-step-n" aria-hidden="true">${number.format(i + 1)}</span><div><p class="dc-step-title" translate="no">${step.title}</p>${rich(step.text)}</div></li>`,
    )}</ol>`;
  },
});
