// The page templates (publish's `pageTemplates`): home, landing, about and pricing, each a starter
// draft of the page kind with P4's sample content. The landing hides the top menu (`menu: hidden`,
// a template setting the frame reads), so its one call to action stands alone. Making a page from
// one (`createFromTemplate`) writes an ordinary draft; nothing is public until it publishes.
import type { SavedBlock } from '@buffcore/contracts/content';
import { type PageTemplate, pageTemplates } from '@buffcore/publish';
import { PAGE_KIND } from '../kind/index.ts';
import { about, pricing } from './about.ts';
import { home, landing } from './home.ts';

/** Each template's name, its body, its fields and the path a page made from it usually takes. */
export const SITE_TEMPLATES = {
  home: { body: home, fields: {}, path: '/' },
  landing: { body: landing, fields: { menu: 'hidden' }, path: '/offer' },
  about: { body: about, fields: {}, path: '/about' },
  pricing: { body: pricing, fields: {}, path: '/pricing' },
} satisfies Record<string, { body: SavedBlock[]; fields: Record<string, unknown>; path: string }>;

export type SiteTemplate = keyof typeof SITE_TEMPLATES;

const entries = Object.entries(SITE_TEMPLATES).map(([name, t]): [string, PageTemplate] => [
  `site.${name}`,
  {
    kind: PAGE_KIND,
    label: `site.templates.${name}`,
    fields: t.fields,
    body: t.body,
  },
]);

/** What the extension puts in `contributes`. */
export const siteTemplates = pageTemplates.add(Object.fromEntries(entries));
