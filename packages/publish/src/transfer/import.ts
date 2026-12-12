import {
  IMPORT_OUTCOMES,
  type ImportOutcome,
  type ImportOutcomeName,
  type ImportRecordsBody,
  type ImportRecordsResult,
} from '@buffcore/contracts/content';
import type { Ctx } from '@buffcore/server';
import { type Attempt, attempt, refusal } from './apply.ts';
import { badRecord, duplicatePath } from './errors.ts';
import { type Entry, readFiles } from './formats.ts';

/**
 * Import records as drafts: a dry run first, which saves nothing and says per record what would
 * happen (create, update, unchanged or refused, with the reason) and gives its fingerprint; then
 * the same files with `confirm` and those fingerprints, which saves each record still unchanged
 * since. Never publishes. One audit line per import, with its counts.
 */

/** Why a record that names no kind or language, where the import names none either, is refused. */
const unnamed = (what: 'kind' | 'locale') =>
  badRecord([{ path: what, message: `a ${what === 'kind' ? 'kind' : 'language'} is needed` }]);

async function one(
  ctx: Ctx,
  body: ImportRecordsBody,
  { ref, record, refused }: Entry,
  seen: { paths: Set<string>; items: Set<string> },
): Promise<ImportOutcome> {
  const kind = record?.kind ?? body.kind ?? null;
  const locale = record?.locale ?? body.locale ?? null;
  const names = { ref, kind, locale, path: record?.path ?? null };
  const done = (result: Attempt) => ({ ...names, ...result });
  if (!record) return done(refusal(ctx, refused as NonNullable<Entry['refused']>));
  if (!kind) return done(refusal(ctx, unnamed('kind')));
  if (!locale) return done(refusal(ctx, unnamed('locale')));
  const at = `${locale} ${record.path}`;
  if (seen.paths.has(at)) return done(refusal(ctx, duplicatePath(record.path)));
  seen.paths.add(at);
  const { title, path, summary, fields, body: blocks } = record;
  const content = { title, path, ...(summary === undefined ? {} : { summary }), fields };
  const confirmWith = body.confirm ? (body.fingerprints[ref] ?? null) : undefined;
  return done(
    await attempt(
      ctx,
      { kind, locale, key: record.key, content: { ...content, body: blocks as never } },
      confirmWith,
      seen.items,
    ),
  );
}

export async function importRecords(
  ctx: Ctx,
  body: ImportRecordsBody,
): Promise<ImportRecordsResult> {
  const seen = { paths: new Set<string>(), items: new Set<string>() };
  const records: ImportOutcome[] = [];
  const counted = () =>
    Object.fromEntries(
      IMPORT_OUTCOMES.map((name) => [name, records.filter((r) => r.outcome === name).length]),
    ) as Record<ImportOutcomeName, number>;
  let finished = false;
  try {
    for (const entry of readFiles(body.format, body.files))
      records.push(await one(ctx, body, entry, seen));
    finished = true;
  } finally {
    // Also when a record fails part-way: the line says what was done before it.
    await ctx.app.hooks.call('server.audit', ctx, {
      action: 'publish.import_records',
      result: finished ? 'ok' : 'error',
      detail: { confirmed: body.confirm, format: body.format, ...counted() },
    });
  }
  return { confirmed: body.confirm, counts: counted(), records };
}
