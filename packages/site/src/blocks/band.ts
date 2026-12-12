// The band: a closing call to action, a title, a line and one button, on the brand's colour or
// quiet on a sunken panel. Stacked on a phone.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { button, line, link, siteBlock, text } from './parts.ts';

export const BAND_TONES = ['brand', 'quiet'] as const;

export const band = siteBlock({
  name: 'band',
  settings: z
    .object({
      title: line(200),
      text: text(300),
      actionLabel: line(60),
      actionLink: link,
      tone: z.enum(BAND_TONES).default('brand'),
    })
    .strict(),
  render: (s) => {
    const look = s.tone === 'brand' ? 'secondary' : 'primary';
    return html`<section class="st st-band"><div class="st-band-box st-${s.tone}"><div class="st-band-words"><h2 translate="no">${s.title}</h2>${s.text ? html`<p translate="no">${s.text}</p>` : ''}</div>${button(s.actionLabel, s.actionLink, look)}</div></section>`;
  },
});
