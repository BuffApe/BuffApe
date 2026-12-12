// A campaign page's check before publish: its end must come after its start, and `afterEnd` can't
// lead back to the page itself. A page may go live at any time, before its start too: its window
// (`window.ts`) keeps it hidden until then.
import { publishChecks } from '@buffcore/publish';
import { PAGE_KIND } from '../kind/index.ts';
import type { CampaignFields } from './fields.ts';

export const campaignCheck = publishChecks.add({
  'site.campaign': async (_ctx, record) => {
    if (record.kind !== PAGE_KIND) return null;
    const { campaignStart, campaignEnd, afterEnd } = record.content.fields as CampaignFields;
    if (campaignStart && campaignEnd && Date.parse(campaignEnd) <= Date.parse(campaignStart)) {
      return 'site.errors.campaignDates';
    }
    if (afterEnd === record.content.path || afterEnd === record.itemId) {
      return 'site.errors.campaignLoop';
    }
    return null;
  },
});
