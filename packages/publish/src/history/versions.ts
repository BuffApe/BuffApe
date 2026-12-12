import type { Body, RecordContent, SavedBlock } from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { findItem, findVersion, findVersions, type VersionRow } from '@buffcore/modules/content';
import { type App, notFound } from '@buffcore/server';
import { currentBody } from '../blocks/check.ts';
import { recordKindOf } from '../records/kinds.ts';

/**
 * A record's history, read from content's versions (contract 2): versions are never deleted, so
 * every save that started a version and every publish is here. Who saved a version, and when, is
 * content's last save of it (`updatedBy`, `updatedAt`, set by `saveDraft`), or, for a version
 * not saved since content kept those, who started it and when.
 */

type Version = VersionRow;

/** Where a version stands now: the record's draft, its live version, or an earlier one. */
export type VersionState = 'draft' | 'live' | 'previous';

/** What changed from the version before it; the first version has no `changes`. */
export interface VersionChanges {
  title: boolean;
  path: boolean;
  blocks: { added: number; removed: number; changed: number };
}

export interface VersionEntry {
  versionId: string;
  versionNo: number;
  state: VersionState;
  /** Who saved it last (an operator's or member's ID, `system`, or a request's anonymous ID). */
  savedBy: string;
  savedAt: string;
  publishedAt: string | null;
  title: string;
  path: string;
  changes: VersionChanges | null;
}

const content = (v: Pick<Version, 'content'>) => v.content as RecordContent;

/** The record's item, refused when missing or not a record. */
export async function recordItem(app: App, em: EntityManager, itemId: string) {
  const item = await findItem(em, { id: itemId });
  if (!item) throw notFound();
  recordKindOf(app, item.kind);
  return item;
}

/** The blocks of a body as this release reads them (a record's body is always a list). */
const blocksOf = (app: App, body: Body): SavedBlock[] => currentBody(app, body) as SavedBlock[];

/**
 * How two bodies differ, in blocks: those with an ID are matched by it; the others by their whole
 * content, a removed one and an added one counting as one changed. Both are read at this release's
 * versions, so an upgrade alone is no change.
 */
export function blockChanges(before: SavedBlock[], after: SavedBlock[]) {
  const counts = { added: 0, removed: 0, changed: 0 };
  const byId = new Map(before.filter((b) => b.id).map((b) => [b.id, JSON.stringify(b)]));
  const loose = new Map<string, number>();
  for (const b of before.filter((b) => !b.id)) {
    const key = JSON.stringify(b);
    loose.set(key, (loose.get(key) ?? 0) + 1);
  }
  let added = 0;
  for (const b of after) {
    const key = JSON.stringify(b);
    if (b.id && byId.has(b.id)) {
      if (byId.get(b.id) !== key) counts.changed++;
      byId.delete(b.id);
    } else if (!b.id && loose.get(key)) {
      loose.set(key, (loose.get(key) as number) - 1);
    } else added++;
  }
  const removed = byId.size + [...loose.values()].reduce((sum, n) => sum + n, 0);
  const paired = Math.min(added, removed);
  counts.changed += paired;
  counts.added = added - paired;
  counts.removed = removed - paired;
  return counts;
}

/** Every version of a record, newest first, with its state, who saved it and what it changed. */
export async function listVersions(
  app: App,
  em: EntityManager,
  itemId: string,
): Promise<VersionEntry[]> {
  const item = await recordItem(app, em, itemId);
  const versions = await findVersions(em, { itemId }, { orderBy: { versionNo: 'asc' } });
  let before: { content: RecordContent; blocks: SavedBlock[] } | null = null;
  const entries: VersionEntry[] = [];
  for (const v of versions) {
    const now = { content: content(v), blocks: blocksOf(app, content(v).body) };
    entries.push({
      versionId: v.id,
      versionNo: v.versionNo,
      state:
        v.id === item.draftVersionId ? 'draft' : v.id === item.liveVersionId ? 'live' : 'previous',
      savedBy: v.updatedBy ?? v.createdBy,
      savedAt: (v.updatedAt ?? v.createdAt).toISOString(),
      publishedAt: v.publishedAt?.toISOString() ?? null,
      title: now.content.title,
      path: now.content.path,
      changes: before && {
        title: before.content.title !== now.content.title,
        path: before.content.path !== now.content.path,
        blocks: blockChanges(before.blocks, now.blocks),
      },
    });
    before = now;
  }
  return entries.reverse();
}

/** One version of a record, its body at this release's block versions (`currentBody`). */
export async function getVersionBody(
  app: App,
  em: EntityManager,
  itemId: string,
  versionId: string,
): Promise<{ versionId: string; versionNo: number; content: RecordContent }> {
  await recordItem(app, em, itemId);
  const version = await findVersion(em, { id: versionId, itemId });
  if (!version) throw notFound();
  return {
    versionId: version.id,
    versionNo: version.versionNo,
    content: { ...content(version), body: currentBody(app, content(version).body) as Body },
  };
}
