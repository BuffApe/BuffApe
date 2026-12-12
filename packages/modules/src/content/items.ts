import type {
  ContentItemDetail,
  ContentItemRow as ItemRowView,
  ContentVersion as VersionView,
} from '@buffcore/contracts/content';
import { matchText, uuidv7 } from '@buffcore/db';
import { type Ctx, notFound, pageOf } from '@buffcore/server';
import { runChecks } from './checks.ts';
import { ContentItem, ContentSet, ContentVersion } from './entities.ts';
import { itemExists, requireState } from './errors.ts';
import { checkContent, readContent } from './kinds.ts';
import { actorId, lockItem, toItem, toVersion, toVersionRow } from './rows.ts';
import { liveSourceVersion, outdatedIds } from './variants.ts';

type Content = Record<string, unknown>;

/**
 * A draft written through these actions by a person (not an agent, a job or a run they started)
 * is edited by hand.
 */
const byHand = (ctx: Ctx, source: DraftSource) => ctx.actor?.kind === 'operator' && !source.runId;

/**
 * Who writes a draft, besides the actor: a generation run passes its ID, which the version
 * records, and may write while the run holds the set in `qa`. Routes never pass it.
 */
export interface DraftSource {
  runId?: string | undefined;
}

/** Items, newest first; `key` is exact, `q` finds keys (the trigram index keeps it fast). */
export async function listItems(
  ctx: Ctx,
  query: {
    kind?: string | undefined;
    locale?: string | undefined;
    key?: string | undefined;
    q?: string | undefined;
    cursor?: string | undefined;
    limit: number;
  },
): Promise<{ items: ItemRowView[]; nextCursor: string | null }> {
  const match = matchText({ columns: ['i.key'], q: query.q ?? '' });
  const rows = await ctx.em
    .createQueryBuilder(ContentItem, 'i')
    .where({
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.locale ? { locale: query.locale } : {}),
      ...(query.key ? { key: query.key } : {}),
      ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
    })
    .andWhere(match.sql, match.params)
    .orderBy({ id: 'desc' })
    .limit(query.limit + 1)
    .getResultList();
  const page = pageOf(rows, query.limit);
  const outdated = await outdatedIds(ctx.em, page.items);
  const items = page.items.map((i) => ({ ...toItem(i), outdated: outdated.has(i.id) }));
  return { items, nextCursor: page.nextCursor };
}

/** An item and its versions, newest first, without their content. */
export async function getItem(ctx: Ctx, itemId: string): Promise<ContentItemDetail> {
  const item = await ctx.em.findOne(ContentItem, { id: itemId });
  if (!item) throw notFound();
  const versions = await ctx.em.find(
    ContentVersion,
    { itemId },
    { orderBy: { versionNo: 'desc' } },
  );
  return { ...toItem(item), versions: versions.map(toVersionRow) };
}

export async function getVersion(
  ctx: Ctx,
  itemId: string,
  versionId: string,
): Promise<VersionView> {
  const version = await ctx.em.findOne(ContentVersion, { id: versionId, itemId });
  if (!version) throw notFound();
  const item = await ctx.em.findOneOrFail(ContentItem, { id: itemId }, { fields: ['kind'] });
  const view = toVersion(version);
  return { ...view, content: readContent(ctx.app, item.kind, view.content as Content) };
}

/** A new item and its first draft. Nothing reaches readers until a set publishes the draft. */
export async function createItem(
  ctx: Ctx,
  input: { kind: string; key: string; locale: string; content: Content },
  source: DraftSource = {},
): Promise<ContentItemDetail> {
  const content = checkContent(ctx, input.kind, input.content);
  const { kind, key, locale } = input;
  if (await ctx.em.count(ContentItem, { kind, key, locale })) throw itemExists;
  const itemId = uuidv7();
  const draftId = uuidv7();
  const item = ctx.em.create(ContentItem, {
    id: itemId,
    kind,
    key,
    locale,
    draftVersionId: draftId,
  });
  const draft = ctx.em.create(ContentVersion, {
    id: draftId,
    itemId,
    versionNo: 1,
    content,
    checks: runChecks(ctx.app, input, content),
    runId: source.runId ?? null,
    editedByHand: byHand(ctx, source),
    createdBy: actorId(ctx),
  });
  await ctx.em.flush(); // one transaction: the item never exists without its draft
  return { ...toItem(item), versions: [toVersionRow(draft)] };
}

/**
 * Write the item's one draft: replace its content, or start a new version when the item has no
 * draft. The kind's code checks run and their results replace the draft's; a QA result no longer
 * applies to new content, so it clears. A draft whose set is in review doesn't change (send the
 * set back first), nor one whose set a run holds in `qa`, unless that run writes it. A language
 * variant's draft records the source version live as it is saved: that's what it translates.
 */
export async function saveDraft(
  ctx: Ctx,
  itemId: string,
  input: Content,
  source: DraftSource = {},
): Promise<VersionView> {
  return ctx.em.transactional(async (em) => {
    const item = await lockItem(em, itemId);
    const content = checkContent(ctx, item.kind, input);
    const checks = runChecks(ctx.app, item, content);
    const sourceVersionId = await liveSourceVersion(em, item);
    if (item.draftVersionId) {
      const draft = await em.findOneOrFail(ContentVersion, { id: item.draftVersionId });
      const set = draft.setId ? await em.findOne(ContentSet, { id: draft.setId }) : null;
      if (set) requireState(set, 'drafting', ...(source.runId ? (['qa'] as const) : []));
      em.assign(draft, {
        content,
        checks,
        qa: null,
        sourceVersionId,
        updatedBy: actorId(ctx),
        updatedAt: new Date(),
      });
      if (source.runId) draft.runId = source.runId;
      if (byHand(ctx, source)) draft.editedByHand = true;
      await em.flush();
      return toVersion(draft);
    }
    const draft = em.create(ContentVersion, {
      id: uuidv7(),
      itemId,
      // Versions are never deleted, so the next number is the count plus one.
      versionNo: (await em.count(ContentVersion, { itemId })) + 1,
      content,
      checks,
      runId: source.runId ?? null,
      sourceVersionId,
      editedByHand: byHand(ctx, source),
      createdBy: actorId(ctx),
      updatedBy: actorId(ctx),
      updatedAt: new Date(),
    });
    item.draftVersionId = draft.id;
    await em.flush();
    return toVersion(draft);
  });
}
