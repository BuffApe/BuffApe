import type { EntityManager } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import type { Storage } from '@buffcore/storage';
import { Upload } from './entities.ts';
import { originalKey, uploadFolder } from './files.ts';

/**
 * How long a handler's transaction may run after `storeUpload` put its original: the processing
 * hook's budget (30 s, `inboundLimits.hookBudgetMs`); a job has no limit, but one that long is
 * not expected.
 */
const HANDLER_BUDGET_MS = 30_000;
/** Safety margin on top, so a slow commit or a clock that differs from the bucket's never bites. */
const MARGIN_MS = 3_600_000;
/** An original with no row is an orphan only once it is older than this. */
export const ORPHAN_AGE_MS = HANDLER_BUDGET_MS + MARGIN_MS;

const ORIGINAL =
  /^uploads\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/original$/;
const AT_ONCE = 500;

export interface Orphan {
  id: string;
  key: string;
  bytes: number;
  /** When the bucket stored it. */
  at: Date;
}

export interface OrphanReport {
  /** The originals older than `ORPHAN_AGE_MS` that no upload row names, oldest first. */
  orphans: Orphan[];
  /** Every `uploads/<id>/original` the bucket lists, of any age. */
  originals: number;
  /** The rows of the uploads table: none, with originals in the bucket, is a database that looks wrong. */
  rows: number;
}

/** The uploads table is empty while the bucket holds originals: a wrong or empty database. */
export const looksWrong = ({ rows, originals }: Pick<OrphanReport, 'rows' | 'originals'>) =>
  rows === 0 && originals > 0;

/**
 * The originals in storage that no row names, and old enough that no writer can still be about
 * to commit one (`ORPHAN_AGE_MS`; an object with no valid time is never old). Only a key shaped
 * `uploads/<id>/original` counts; nothing is changed. Throws when storage can't answer.
 */
export async function findOrphanOriginals(
  em: EntityManager,
  storage: Storage,
  now = new Date(),
): Promise<OrphanReport> {
  const cutoff = now.getTime() - ORPHAN_AGE_MS;
  const old = new Map<string, Orphan>();
  let originals = 0;
  for (const { key, bytes, at } of await storage.list('uploads/')) {
    const id = ORIGINAL.exec(key)?.[1];
    if (!id) continue;
    originals++;
    if (at.getTime() < cutoff) old.set(id, { id, key, bytes, at });
  }
  const ids = [...old.keys()];
  for (let from = 0; from < ids.length; from += AT_ONCE) {
    const rows = await em.find(
      Upload,
      { id: { $in: ids.slice(from, from + AT_ONCE) } },
      { fields: ['id'] },
    );
    for (const { id } of rows) old.delete(id);
  }
  const orphans = [...old.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  return { orphans, originals, rows: await em.count(Upload) };
}

/**
 * Remove exactly the listed orphans, and only those: right before each, it asks the bucket again
 * for that original's age and the database again for its row, so one that is younger than the
 * guard now or has a row by now stays. Refuses a database whose uploads table is empty while the bucket holds originals (asked again here). Answers how many it
 * removed.
 */
export async function removeOrphanOriginals(
  em: EntityManager,
  storage: Storage,
  report: OrphanReport,
  now = new Date(),
): Promise<number> {
  // Asked again here, so a stale or hand-built report cannot skip the refusal.
  if (looksWrong({ rows: await em.count(Upload), originals: report.originals }))
    throw new Error('The uploads table is empty but the bucket holds originals');
  let removed = 0;
  for (const { id, key } of report.orphans) {
    if (key !== originalKey(id)) continue;
    const current = (await storage.list(uploadFolder(id))).find((object) => object.key === key);
    if (!current || !(current.at.getTime() < now.getTime() - ORPHAN_AGE_MS)) continue;
    if (await em.count(Upload, { id })) continue;
    await storage.remove(key);
    removed++;
  }
  return removed;
}

/**
 * The daily count: how many originals have no row, in one log line when there are any. It removes
 * nothing, and what goes wrong here (storage, the database) is logged, never thrown.
 */
export async function countOrphanOriginals(
  ctx: Ctx,
  storage: Storage,
  now = new Date(),
): Promise<void> {
  try {
    const { orphans } = await findOrphanOriginals(ctx.em, storage, now);
    if (orphans.length) {
      ctx.log.warn(
        { orphans: orphans.length },
        'upload originals older than an hour have no row; nothing was removed. List them with `ape uploads orphans`',
      );
    }
  } catch (error) {
    ctx.log.error({ error: String(error) }, 'upload originals could not be counted');
  }
}
