// The page kind (contract 2): a product's own page at `/` (the home) or any other free path, with
// no prefix, drawn in the site layout and listed in the sitemap. `menu` is a template setting the
// frame reads (`src/frame/`): a campaign page hides the top menu so its one call to action stands
// alone. Where a page may go live is checked before publish (`path.ts`). A campaign's dates and
// where it leads after are `src/campaigns/`.
import type { RecordKindDef } from '@buffcore/contracts/content';
import { z } from 'zod';
import { campaignFields } from '../campaigns/fields.ts';

/** The kind's name: the key's own (`site.`), as an extension's entries are. */
export const PAGE_KIND = 'site.page';

/** Whether the top bar shows the menu: `hidden` on a campaign page (the landing template). */
export const MENU_CHOICES = ['shown', 'hidden'] as const;

export const pageKind: RecordKindDef = {
  kind: PAGE_KIND,
  layout: 'site',
  listed: true,
  fields: {
    menu: z.enum(MENU_CHOICES).default('shown'),
    ...campaignFields,
  },
};
