// Kept pages cleared at a campaign's start and at its end: when a page goes live, or is rolled
// back, a job is queued for each of those times still ahead. It clears every kept page: the
// page's own (its 404 before the start, its page before the end), the sitemap, and menus on other
// pages that link it. A boundary is rare, and a kept page and the sitemap are kept no longer than
// the next boundary anyway (publish's `pageGates`), so a missed job can't serve a stale one.
import { ALL_PAGES, clearPages, getRecord, getVersionBody } from '@buffcore/publish';
import { type Ctx, enqueue, type JobDef } from '@buffcore/server';
import { PAGE_KIND } from '../kind/index.ts';
import type { CampaignFields } from './fields.ts';

/** The job that clears kept pages at a campaign's start or end. */
export const CAMPAIGN_CHANGED = 'site.campaign_changed';

/** A record's event, as its subscriber gets it. */
interface Delivery {
  subject?: { id: string } | null;
}

/** Queue a clear at the live page's start and end, each when still ahead. */
async function queueChanges(ctx: Ctx, itemId: string): Promise<void> {
  const record = await getRecord(ctx.app, ctx.em, itemId).catch((error: unknown) => {
    ctx.log.warn({ err: error, itemId }, 'campaign page not read; no clear queued');
    return null;
  });
  if (record?.kind !== PAGE_KIND || !record.liveVersionId) return;
  const live = await getVersionBody(ctx.app, ctx.em, itemId, record.liveVersionId);
  const { campaignStart, campaignEnd } = live.content.fields as CampaignFields;
  for (const at of [campaignStart, campaignEnd]) {
    const wait = at ? Date.parse(at) - Date.now() : 0;
    if (wait <= 0) continue;
    await enqueue(ctx, CAMPAIGN_CHANGED, {}, { key: `${itemId}@${at}`, delay: wait });
  }
}

export const campaignJobs: JobDef[] = [
  ...['content_published', 'content_rolled_back'].map((on) => ({
    name: `site.campaign_on_${on.replace('content_', '')}`,
    on,
    run: async (payload: unknown, ctx: Ctx) => {
      const id = (payload as Delivery).subject?.id;
      if (id) await queueChanges(ctx, id);
    },
  })),
  { name: CAMPAIGN_CHANGED, run: (_payload, ctx) => clearPages(ctx.app, [ALL_PAGES]) },
];
