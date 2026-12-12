// The FAQ: a title and questions, each answer a `<details>` that opens in place (no script), the
// first open. An answer is publish's safe Markdown, so it may hold a link.
import { html, markdown } from '@buffcore/publish';
import { z } from 'zod';
import { icon } from './icons.ts';
import { box, head, line, siteBlock, text } from './parts.ts';

export const faq = siteBlock({
  name: 'faq',
  settings: z
    .object({
      title: text(200),
      items: z
        .array(z.object({ question: line(300), answer: line(5_000) }).strict())
        .min(1)
        .max(30),
    })
    .strict(),
  render: (s) => {
    const items = s.items.map(
      (item, i) =>
        html`<details${i === 0 ? html` open` : ''}><summary><span translate="no">${item.question}</span>${icon('chevron-down', 'sm')}</summary><div class="st-answer" translate="no">${markdown(item.answer)}</div></details>`,
    );
    return box('faq', html`${head(s.title)}<div class="st-faq-list">${items}</div>`, {
      narrow: true,
    });
  },
});
