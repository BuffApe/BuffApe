// A campaign page's window (publish's `pageGates`): shown from its start until its end (before
// it, not found and out of the sitemap and menus); after it, its path leads to `afterEnd` (a 302, since the campaign may come back), or answers not found
// without one, and the sitemap leaves it out. Publish leads there only when a shown live page is
// at the target, so a draft is never revealed and no loop forms.
import type { GateTarget, PageGate } from '@buffcore/publish';
import { PAGE_KIND } from '../kind/index.ts';
import type { CampaignFields } from './fields.ts';

const date = (value: string | undefined) => (value ? new Date(value) : null);

/** Where `afterEnd` leads: a path, or a record. */
export const afterTarget = (value: string | undefined): GateTarget | null =>
  value ? (value.startsWith('/') ? { path: value } : { itemId: value }) : null;

/** A page's window, or none when it has no dates. */
export const campaignWindow: PageGate = ({ kind, fields }) => {
  if (kind !== PAGE_KIND) return null;
  const { campaignStart, campaignEnd, afterEnd } = fields as CampaignFields;
  if (!campaignStart && !campaignEnd) return null;
  return { start: date(campaignStart), end: date(campaignEnd), after: afterTarget(afterEnd) };
};
