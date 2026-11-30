import type { ContentRead } from '@buffcore/contracts/content';
import { fallbackChain } from '@buffcore/i18n';
import type { Ctx } from '@buffcore/server';
import { ContentItem, ContentVersion } from './entities.ts';

/**
 * What a reader sees of an item: its published content in the reader's language, or the nearest
 * language that has some (`es-US`, then `es`, then `en`), with the number of the version served. A preview of a set (`actor.preview.setId`)
 * sees that set's drafts in place of what is live, so the operator sees what publishing would show.
 * Null when nothing is published. Product routes use this to read content.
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
    return { kind, key, locale, versionNo: version.versionNo, content: version.content };
  }
  return null;
}
