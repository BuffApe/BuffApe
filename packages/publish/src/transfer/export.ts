import {
  type ExportRecordsResult,
  MAX_IMPORT_CHARS,
  MAX_TRANSFER_RECORDS,
  type RecordContent,
  type SavedBlock,
} from '@buffcore/contracts/content';
import { findItems, findVersionOrFail, type ItemRow } from '@buffcore/modules/content';
import type { Ctx } from '@buffcore/server';
import { currentBody } from '../blocks/check.ts';
import { recordKindOf, recordKinds } from '../records/kinds.ts';
import { toRecord } from '../records/status.ts';
import { tooLarge, tooManyRecords } from './errors.ts';
import { type ExportedRecord, type Format, writeFiles } from './formats.ts';

/**
 * Export records of one kind, or of every record kind, in one language or all: each record once,
 * marked with its status and which version it is. That's its live version, or with `drafts` its
 * draft; a record without that one gives the other, and a record taken down with no draft its
 * newest (`previous`). Bodies are read for use (`currentBody`), at this release's block versions.
 * Nothing about people: a record's versions hold none. Refused past 500 records, or past the
 * characters one import takes (`too_large`): export a kind or a language at a time.
 */

type Item = ItemRow;

async function exported(ctx: Ctx, item: Item, drafts: boolean): Promise<ExportedRecord> {
  const { status } = await toRecord(ctx.em, item);
  const live = item.liveVersionId ?? null;
  const draft = item.draftVersionId ?? null;
  const id = drafts ? (draft ?? live) : (live ?? draft);
  const version = await findVersionOrFail(ctx.em, id ? { id } : { itemId: item.id }, {
    orderBy: { versionNo: 'desc' },
  });
  const content = version.content as RecordContent;
  return {
    kind: item.kind,
    locale: item.locale,
    key: item.key,
    path: content.path,
    title: content.title,
    ...(content.summary === undefined ? {} : { summary: content.summary }),
    status,
    version: !id ? 'previous' : id === live ? 'live' : 'draft',
    fields: content.fields,
    body: currentBody(ctx.app, content.body) as SavedBlock[],
  };
}

export async function exportRecords(
  ctx: Ctx,
  query: {
    kind?: string | undefined;
    locale?: string | undefined;
    format: Format;
    drafts: boolean;
  },
  max = MAX_TRANSFER_RECORDS,
  maxChars = MAX_IMPORT_CHARS,
): Promise<ExportRecordsResult> {
  const kinds = query.kind
    ? [recordKindOf(ctx.app, query.kind).kind]
    : [...recordKinds.entries(ctx.app).keys()];
  const items = await findItems(
    ctx.em,
    { kind: { $in: kinds }, ...(query.locale ? { locale: query.locale } : {}) },
    { orderBy: { id: 'asc' }, limit: max + 1 },
  );
  if (items.length > max) throw tooManyRecords;
  const records: ExportedRecord[] = [];
  for (const item of items) records.push(await exported(ctx, item, query.drafts));
  const files = writeFiles(query.format, records);
  // Every export can be imported back: no larger than one import takes.
  if (files.reduce((n, f) => n + f.text.length, 0) > maxChars) throw tooLarge;
  return { format: query.format, count: records.length, files };
}
