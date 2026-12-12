import type {
  Body,
  ContentRecord,
  ContentRecordDetail,
  RecordContent,
  RecordStatus,
} from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import {
  findItem,
  findVersionOrFail,
  findVersions,
  type ItemRow,
  type VersionRow,
} from '@buffcore/modules/content';
import { type App, notFound } from '@buffcore/server';
import { currentBody } from '../blocks/check.ts';
import { ScheduleEntity } from './entities.ts';
import { revisionOf } from './revision.ts';

type Item = ItemRow;
type Version = VersionRow;

/**
 * Where a record stands, worked out from content's pointers and the schedule, never stored:
 * live is `published` (a newer draft or schedule doesn't change that); else a scheduled draft is
 * `scheduled`; else a record that was live once is `unpublished`; else it's a `draft`.
 */
export function statusOf(state: {
  live: boolean;
  scheduled: boolean;
  wasLive: boolean;
}): RecordStatus {
  if (state.live) return 'published';
  if (state.scheduled) return 'scheduled';
  return state.wasLive ? 'unpublished' : 'draft';
}

const content = (v: Pick<Version, 'content'>) => v.content as RecordContent;

/** A record as lists, the API and MCP show it. */
export async function toRecord(em: EntityManager, item: Item): Promise<ContentRecord> {
  const versions = await findVersions(
    em,
    { itemId: item.id },
    {
      orderBy: { versionNo: 'desc' },
      fields: ['id', 'versionNo', 'state', 'content', 'createdAt', 'publishedAt'],
    },
  );
  const live = versions.find((v) => v.id === item.liveVersionId);
  const draft = versions.find((v) => v.id === item.draftVersionId);
  const schedule = draft
    ? await em.findOne(ScheduleEntity, { itemId: item.id, versionId: draft.id })
    : null;
  const shown = live ?? draft ?? versions[0];
  if (!shown) throw notFound();
  const updated = Math.max(...versions.map((v) => (v.publishedAt ?? v.createdAt).getTime()));
  return {
    itemId: item.id,
    kind: item.kind,
    key: item.key,
    locale: item.locale,
    sourceItemId: item.sourceItemId ?? null,
    status: statusOf({
      live: Boolean(live),
      scheduled: Boolean(schedule),
      wasLive: versions.some((v) => v.publishedAt),
    }),
    path: content(shown).path,
    title: content(shown).title,
    liveVersionId: item.liveVersionId ?? null,
    draftVersionId: item.draftVersionId ?? null,
    publishAt: schedule?.publishAt.toISOString() ?? null,
    publishedAt: live?.publishedAt?.toISOString() ?? null,
    updatedAt: new Date(updated).toISOString(),
  };
}

/**
 * A record with the content of its draft, or of its live version when it has no draft, its body
 * at this release's block versions (`currentBody`): a body stored by an earlier release is
 * upgraded as it is read, and stored so on its next save.
 */
export async function getRecord(
  app: App,
  em: EntityManager,
  itemId: string,
): Promise<ContentRecordDetail> {
  const item = await findItem(em, { id: itemId });
  if (!item) throw notFound();
  const record = await toRecord(em, item);
  const versionId = item.draftVersionId ?? item.liveVersionId;
  const version = versionId
    ? await findVersionOrFail(em, { id: versionId })
    : await findVersionOrFail(em, { itemId }, { orderBy: { versionNo: 'desc' } });
  return {
    ...record,
    versionId: version.id,
    versionNo: version.versionNo,
    revision: await revisionOf(em, item),
    content: { ...content(version), body: currentBody(app, content(version).body) as Body },
  };
}

/** The paths a record holds now: its live version's and its draft's. */
export async function heldPaths(em: EntityManager, item: Item): Promise<string[]> {
  const ids = [item.liveVersionId, item.draftVersionId].filter((id): id is string => Boolean(id));
  if (!ids.length) return [];
  const versions = await findVersions(em, { id: { $in: ids } }, { fields: ['content'] });
  return versions.map((v) => content(v).path);
}
