import type { EntityManager } from '@buffcore/db';
import { ContentItem, ContentSet, ContentVersion } from './entities.ts';

/** A published set as a product's seeds write it: fixed IDs, each item live at its first version. */
export interface PublishedSeed {
  set: { id: string; displayId: string; kind: string; title: string; locale?: string };
  /** Who approved it (an operator's user ID), and when. */
  by: string;
  at: Date;
  items: {
    id: string;
    versionId: string;
    kind: string;
    key: string;
    locale: string;
    content: Record<string, unknown>;
    /** A variant: the item and version it was translated from. */
    sourceItemId?: string;
    sourceVersionId?: string;
  }[];
}

/** Seed a published set and its items, once: nothing is written when the set is there already. */
export async function seedPublished(em: EntityManager, seed: PublishedSeed): Promise<void> {
  if (await em.findOne(ContentSet, { id: seed.set.id })) return;
  const { by, at } = seed;
  em.create(ContentSet, {
    ...seed.set,
    state: 'published',
    approvedBy: by,
    approvedAt: at,
    publishedAt: at,
    createdBy: by,
    createdAt: at,
  });
  for (const item of seed.items) {
    const { id, versionId, kind, key, locale, content, sourceItemId, sourceVersionId } = item;
    em.create(ContentItem, {
      ...{ id, kind, key, locale, liveVersionId: versionId },
      ...(sourceItemId ? { sourceItemId } : {}),
    });
    em.create(ContentVersion, {
      ...{ id: versionId, itemId: id, versionNo: 1, state: 'published', content },
      ...(sourceVersionId ? { sourceVersionId } : {}),
      ...{ setId: seed.set.id, editedByHand: true, createdBy: by, createdAt: at, publishedAt: at },
    });
  }
}
