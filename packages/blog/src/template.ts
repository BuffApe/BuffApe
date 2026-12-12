// The post's start (the `pageTemplates` seam): a short opening, a heading and a paragraph, saved as
// an ordinary draft through `createRecord` when a writer picks it. Nothing publishes.
import { pageTemplates } from '@buffcore/publish';
import { POST_KIND } from './kind.ts';

export const POST_TEMPLATE = 'blog.post';

export const postTemplate = pageTemplates.add({
  [POST_TEMPLATE]: {
    kind: POST_KIND,
    label: 'blog.templates.post',
    summary: 'One line on what this post is about.',
    body: [
      {
        type: 'paragraph',
        version: 1,
        settings: { text: 'Open with what a reader should take away.' },
      },
      { type: 'heading', version: 1, settings: { level: 2, text: 'The details' } },
      {
        type: 'paragraph',
        version: 1,
        settings: { text: 'Say what changed, how to use it, and what comes next.' },
      },
    ],
  },
});
