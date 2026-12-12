// The `ape-site-tool` skill's example, as a product writes it: an analytics script in the head,
// behind the visitor's consent, a site verification tag, and the reading time under a doc.
import { frameParts, html } from '../../../server.ts';

export const analytics = frameParts.add({
  'extras.analytics': {
    place: 'head',
    consent: 'analytics',
    settings: { site: 'example' },
    render: (_page, settings) =>
      html`<script src="/tools/stats.js" data-site="${settings.site}" defer></script>`,
  },
  'extras.verification': {
    place: 'head',
    render: () => html`<meta name="site-verification" content="example-token">`,
  },
  'extras.reading_time': {
    place: 'after_body',
    layouts: ['docs'],
    render: ({ record, t }) => {
      const minutes = record?.fields.reading_time;
      return typeof minutes === 'number'
        ? html`<p class="pp-muted">${t('extras.readingTime', { minutes })}</p>`
        : null;
    },
  },
});
