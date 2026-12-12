import type {
  ContentSetDetail,
  ContentSetRow,
  ContentSetState,
  ContentSet as SetView,
} from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { type Ctx, notFound, pageOf } from '@buffcore/server';
import { openItem, openItemAbout, resolveByRef } from '../inbox/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { ContentItem, ContentSet, ContentVersion } from './entities.ts';
import { requireState, setEmpty, versionNotAddable } from './errors.ts';
import type { DraftSource } from './items.ts';
import { actorId, lockSet, setRef, toSet, toVersionRow } from './rows.ts';

/** How many versions each of these sets holds. */
async function versionCounts(em: EntityManager, setIds: string[]): Promise<Map<string, number>> {
  if (!setIds.length) return new Map();
  const rows = await em.execute<{ set_id: string; n: number }[]>(
    `select set_id, count(*)::int as n from content_versions
     where set_id in (${setIds.map(() => '?').join(', ')}) group by set_id`,
    setIds,
  );
  return new Map(rows.map((r) => [r.set_id, r.n]));
}

/** Sets, newest first, with their version counts; `itemId` keeps those holding one of its versions. */
export async function listSets(
  ctx: Ctx,
  query: {
    kind?: string | undefined;
    state?: ContentSetState | undefined;
    itemId?: string | undefined;
    cursor?: string | undefined;
    limit: number;
  },
): Promise<{ items: ContentSetRow[]; nextCursor: string | null }> {
  const holding = query.itemId
    ? (
        await ctx.em.execute<{ set_id: string }[]>(
          'select distinct set_id from content_versions where item_id = ? and set_id is not null',
          [query.itemId],
        )
      ).map((r) => r.set_id)
    : undefined;
  if (holding?.length === 0) return { items: [], nextCursor: null };
  const id = {
    ...(holding ? { $in: holding } : {}),
    ...(query.cursor ? { $lt: query.cursor } : {}),
  };
  const rows = await ctx.em.find(
    ContentSet,
    {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.state ? { state: query.state } : {}),
      ...(holding || query.cursor ? { id } : {}),
    },
    { orderBy: { id: 'desc' }, limit: query.limit + 1 },
  );
  const page = pageOf(rows, query.limit);
  const counts = await versionCounts(
    ctx.em,
    page.items.map((s) => s.id),
  );
  const items = page.items.map((s) => ({ ...toSet(s), versionCount: counts.get(s.id) ?? 0 }));
  return { items, nextCursor: page.nextCursor };
}

export async function createSet(
  ctx: Ctx,
  input: { kind: string; title: string; locale?: string | undefined },
): Promise<SetView> {
  const set = ctx.em.create(ContentSet, {
    displayId: await newDisplayId(ctx.em, ContentSet, 'CS'),
    kind: input.kind,
    title: input.title,
    locale: input.locale ?? null,
    createdBy: actorId(ctx),
  });
  await ctx.em.flush();
  return toSet(set);
}

/**
 * A set and its versions (without content), each with its item's kind, key, locale and live
 * version, ordered by item. A set holds at most one version of an item.
 */
export async function getSet(ctx: Ctx, setId: string): Promise<ContentSetDetail> {
  const set = await ctx.em.findOne(ContentSet, { id: setId });
  if (!set) throw notFound();
  const versions = await ctx.em.find(ContentVersion, { setId });
  const versionOf = new Map(versions.map((v) => [v.itemId, v]));
  const items = await ctx.em.find(
    ContentItem,
    { id: { $in: [...versionOf.keys()] } },
    { orderBy: { kind: 'asc', key: 'asc', locale: 'asc' } },
  );
  return {
    ...toSet(set),
    versions: items.flatMap((item) => {
      const version = versionOf.get(item.id);
      if (!version) return [];
      const { kind, key, locale } = item;
      return [
        { ...toVersionRow(version), kind, key, locale, liveVersionId: item.liveVersionId ?? null },
      ];
    }),
  };
}

/** The set's states a write may find it in: a run's own write may find it held in `qa`. */
const writable = (source: DraftSource): ContentSetState[] =>
  source.runId ? ['drafting', 'qa'] : ['drafting'];

/**
 * Add a draft to a set that is being drafted, or that the run adding it holds. A draft belongs to
 * one set at a time.
 */
export async function addVersion(
  ctx: Ctx,
  setId: string,
  versionId: string,
  source: DraftSource = {},
): Promise<void> {
  await ctx.em.transactional(async (em) => {
    requireState(await lockSet(em, setId), ...writable(source));
    const added = await em.nativeUpdate(
      ContentVersion,
      { id: versionId, state: 'draft', setId: null },
      { setId },
    );
    if (added) return;
    const version = await em.findOne(ContentVersion, { id: versionId });
    if (!version) throw notFound();
    if (version.setId !== setId) throw versionNotAddable;
  });
}

/** Take a draft out of a set being drafted or reviewed (a reviewer can drop an item). It stays on its item. */
export async function removeVersion(ctx: Ctx, setId: string, versionId: string): Promise<void> {
  await ctx.em.transactional(async (em) => {
    requireState(await lockSet(em, setId), 'drafting', 'in_review');
    const removed = await em.nativeUpdate(
      ContentVersion,
      { id: versionId, setId },
      { setId: null },
    );
    if (!removed) throw notFound();
  });
}

/** Move a set being drafted (or held by the run writing it) to review; it must hold a version. */
async function toReview(em: EntityManager, setId: string, source: DraftSource) {
  const set = await lockSet(em, setId);
  requireState(set, ...writable(source));
  const versions = await em.count(ContentVersion, { setId });
  if (!versions) throw setEmpty;
  set.state = 'in_review';
  await em.flush();
  return { set, versions };
}

/**
 * Move a set to review without a review item, for a caller that approves and publishes it at
 * once in the same transaction (a package's own one-click publish), so the inbox has nothing to
 * resolve. Anyone else's set goes through `submitSet`, which opens one.
 */
export async function submitUnreviewed(ctx: Ctx, setId: string): Promise<SetView> {
  return ctx.em.transactional(async (em) => toSet((await toReview(em, setId, {})).set));
}

/**
 * Send a set for review: its drafts stop changing and a `set_review` item opens in the inbox. The
 * run holding a set submits it from `qa`; a set that went back to a run from review still has
 * its open review item, so no second one opens.
 */
export async function submitSet(
  ctx: Ctx,
  setId: string,
  source: DraftSource = {},
): Promise<SetView> {
  return ctx.em.transactional(async (em) => {
    const { set, versions } = await toReview(em, setId, source);
    if (await openItemAbout({ em }, setRef(set.id))) return toSet(set);
    await openItem(
      { ...ctx, em },
      {
        kind: 'set_review',
        subject: set.title,
        ref: setRef(set.id),
        detail: { setId: set.id, displayId: set.displayId, versions },
      },
    );
    return toSet(set);
  });
}

/**
 * A generation run takes hold of a set while it writes and checks its drafts: `qa`, in which they
 * refuse every edit but the run's. From drafting, or from review (its review item stays open).
 */
export async function holdSet(ctx: Ctx, setId: string): Promise<SetView> {
  return ctx.em.transactional(async (em) => {
    const set = await lockSet(em, setId);
    requireState(set, 'drafting', 'in_review');
    set.state = 'qa';
    await em.flush();
    return toSet(set);
  });
}

/**
 * A run lets go of a set without submitting it (cancelled or failed): back to review when its
 * review item is still open, else to drafting.
 */
export async function releaseSet(ctx: Ctx, setId: string): Promise<SetView> {
  return ctx.em.transactional(async (em) => {
    const set = await lockSet(em, setId);
    requireState(set, 'qa');
    const inReview = await openItemAbout({ em }, setRef(set.id));
    set.state = inReview ? 'in_review' : 'drafting';
    await em.flush();
    return toSet(set);
  });
}

/** Return a set in review to drafting with the reviewer's note; its review item closes. */
export async function sendBack(ctx: Ctx, setId: string, note: string): Promise<SetView> {
  return ctx.em.transactional(async (em) => {
    const set = await lockSet(em, setId);
    requireState(set, 'in_review');
    set.state = 'drafting';
    set.note = note;
    await em.flush();
    await resolveByRef({ ...ctx, em }, setRef(set.id), 'sent_back');
    return toSet(set);
  });
}
