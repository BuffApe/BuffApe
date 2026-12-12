// A quote: what someone said, their name and an optional role, on a sunken band in the reading
// column. The initial in the circle is drawn from the name, hidden from screen readers.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { box, line, siteBlock, text } from './parts.ts';

export const quote = siteBlock({
  name: 'quote',
  settings: z.object({ text: line(1_000), name: line(100), role: text(100) }).strict(),
  render: (s) => {
    const initial = Array.from(s.name)[0];
    const who = html`<figcaption><span class="st-avatar" aria-hidden="true" translate="no">${initial}</span><span class="st-who"><strong translate="no">${s.name}</strong>${s.role ? html`<span translate="no">${s.role}</span>` : ''}</span></figcaption>`;
    return box(
      'quote',
      html`<figure><blockquote translate="no">${s.text}</blockquote>${who}</figure>`,
      { narrow: true, tone: 'sunken' },
    );
  },
});
