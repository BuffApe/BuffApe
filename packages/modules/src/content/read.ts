import type { ContentRead } from '@buffcore/contracts/content';
import { fallbackChain } from '@buffcore/i18n';
import type { Ctx } from '@buffcore/server';
import { ContentItem, ContentVersion } from './entities.ts';
import { readContent, shownNow } from './kinds.ts';

/**
 * What a reader sees of an item: its published content in the reader's language, or the nearest
 * language that has some (`es-US`, then `es`, then `en`), with the number of the version served. A preview of a set (`actor.preview.setId`)
 * sees that set's drafts in place of what is live, so the operator sees what publishing would show.
 * A live version its kind doesn't show now (`shown`: a campaign page outside its dates) counts as
 * none in its language, so the next language answers, as its public page falls back. Null when
 * nothing is published. Product routes use this to read content.
 */
export async function getPublished(
  ctx: Ctx,
  kind: string,
  key: string,
): Promise<ContentRead | null> {
  const chain = fallbackChain(ctx.locale);
  const items = await ctx.em.find(ContentItem, { kind, key, locale: { $in: chain } });
  if (!items.length) return null;
  const setId = ctx.actor?.preview?.setId;
  const drafts = setId
    ? await ctx.em.find(
        ContentVersion,
        { itemId: { $in: items.map((i) => i.id) }, setId, state: 'draft' },
        { fields: ['itemId'] },
      )
    : [];
  for (const locale of chain) {
    const item = items.find((i) => i.locale === locale);
    if (!item) continue;
    const versionId = drafts.find((d) => d.itemId === item.id)?.id ?? item.liveVersionId;
    if (!versionId) continue;
    const version = await ctx.em.findOneOrFail(ContentVersion, { id: versionId });
    const stored = version.content as Record<string, unknown>;
    if (versionId === item.liveVersionId && !shownNow(ctx.app, kind, stored)) continue;
    const content = readContent(ctx.app, kind, stored);
    return { kind, key, locale, versionNo: version.versionNo, content };
  }
  return null;
}
