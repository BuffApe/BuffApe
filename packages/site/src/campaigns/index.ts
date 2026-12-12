// Campaign dates (CT16): a page shown from its start until its end, its path leading after the end
// to a set target. The fields (`fields.ts`), the window publish reads on every page and the sitemap
// (`window.ts`), the check before publish (`check.ts`) and the clear at the end (`ended.ts`).
import { pageGates } from '@buffcore/publish';
import { campaignWindow } from './window.ts';

export { campaignCheck } from './check.ts';
export { CAMPAIGN_CHANGED, campaignJobs } from './ended.ts';
export { type CampaignFields, campaignFields } from './fields.ts';
export { afterTarget, campaignWindow } from './window.ts';

export const campaignGate = pageGates.add({ 'site.campaign': campaignWindow });
