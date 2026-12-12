// A docs image: an upload in a frame with its alt text and an optional caption under it (P2's
// figure). Until the upload has a public URL it renders as nothing, as the core image does.
import { zId } from '@buffcore/contracts';
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { docsBlock } from './parts.ts';

export const image = docsBlock({
  name: 'image',
  settings: z
    .object({
      uploadId: zId,
      alt: z.string().trim().max(500),
      caption: z.string().trim().max(300).default(''),
    })
    .strict(),
  uploads: ['uploadId'],
  render: (settings, { mediaUrl }) => {
    const src = mediaUrl(settings.uploadId);
    if (!src) return null;
    return html`<figure class="dc-figure"><div><img src="${src}" alt="${settings.alt}" loading="lazy" decoding="async"></div>${settings.caption ? html`<figcaption translate="no">${settings.caption}</figcaption>` : ''}</figure>`;
  },
});
