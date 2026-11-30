import type { ContentItemDetail } from '@buffcore/contracts/content';
import { type EntityManager, type InferEntity, uuidv7 } from '@buffcore/db';
import { type Ctx, notFound } from '@buffcore/server';
import { runChecks } from './checks.ts';
import { ContentItem, ContentVersion } from './entities.ts';
import { itemExists, sourceNotLive } from './errors.ts';
import { actorId, toItem, toVersionRow } from './rows.ts';

/**
 * Language variants: an item for the same kind and key in another language, made from a source
 * item. Each draft of a variant records the source version that was live when it was saved, so
 * the items list can say when the source has moved on.
 */

type ItemEntity = InferEntity<typeof ContentItem>;

/**
 * A variant of a published item in `locale`: its first draft copies the source's live content
 * (its schema already read it) and records where it came from. The kind's code checks run again,
 * since a check can depend on the language.
 */
export async function addVariant(
  ctx: Ctx,
  sourceItemId: string,
  locale: string,
): Promise<ContentItemDetail> {
  const source = await ctx.em.findOne(ContentItem, { id: sourceItemId });
  if (!source) throw notFound();
  if (!source.liveVersionId) throw sourceNotLive;
  const { kind, key } = source;
  if (await ctx.em.count(ContentItem, { kind, key, locale })) throw itemExists;
  const live = await ctx.em.findOneOrFail(ContentVersion, { id: source.liveVersionId });
  const itemId = uuidv7();
  const draftId = uuidv7();
  const item = ctx.em.create(ContentItem, {
    id: itemId,
    kind,
    key,
    locale,
    sourceItemId,
    draftVersionId: draftId,
  });
  const draft = ctx.em.create(ContentVersion, {
    id: draftId,
    itemId,
    versionNo: 1,
    content: live.content,
    checks: runChecks(ctx.app, { kind, key, locale }, live.content),
    sourceVersionId: live.id,
    createdBy: actorId(ctx),
  });
  await ctx.em.flush(); // one transaction: the item never exists without its draft
  return { ...toItem(item), versions: [toVersionRow(draft)] };
}

/** For a variant's draft: the source's live version now (null for an item that isn't a variant). */
export async function liveSourceVersion(
  em: EntityManager,
  item: ItemEntity,
): Promise<string | null> {
  if (!item.sourceItemId) return null;
  const source = await em.findOne(ContentItem, { id: item.sourceItemId });
  return source?.liveVersionId ?? null;
}

/**
 * Which of these items are outdated variants: the source version recorded on their current
 * version (the draft, else the live one) is no longer the source's live version.
 */
export async function outdatedIds(em: EntityManager, items: ItemEntity[]): Promise<Set<string>> {
  const variants = items.filter((i) => i.sourceItemId);
  if (!variants.length) return new Set();
  const current = (i: ItemEntity) => i.draftVersionId ?? i.liveVersionId;
  const sources = await em.find(
    ContentItem,
    { id: { $in: variants.map((i) => i.sourceItemId as string) } },
    { fields: ['liveVersionId'] },
  );
  const versions = await em.find(
    ContentVersion,
    { id: { $in: variants.flatMap((i) => current(i) ?? []) } },
    { fields: ['sourceVersionId'] },
  );
  const liveOf = new Map(sources.map((s) => [s.id, s.liveVersionId ?? null]));
  const madeFrom = new Map(versions.map((v) => [v.id, v.sourceVersionId ?? null]));
  return new Set(
    variants
      .filter((i) => {
        const recorded = madeFrom.get(current(i) ?? '') ?? null;
        return recorded !== (liveOf.get(i.sourceItemId as string) ?? null);
      })
      .map((i) => i.id),
  );
}
