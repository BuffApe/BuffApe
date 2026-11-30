import { uuidv7 } from '@buffcore/db';
import type { Storage } from '@buffcore/storage';
import { createTestStorage } from '@buffcore/storage/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { onRetention } from '../privacy/index.ts';
import { Upload } from './entities.ts';
import { originalKey, processedKey } from './files.ts';
import {
  countOrphanOriginals,
  findOrphanOriginals,
  looksWrong,
  ORPHAN_AGE_MS,
  removeOrphanOriginals,
} from './orphans.ts';
import { ACCOUNT, uploadsApp } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const MINUTE = 60_000;
let u: Awaited<ReturnType<typeof uploadsApp>>;
let scratch: Awaited<ReturnType<typeof createTestStorage>>;
const body = new TextEncoder().encode('private example content');
const put = async (key: string) => void (await scratch.storage.put(key, body));
const has = async (key: string) => (await scratch.storage.get(key)) !== null;
/** A moment after the bucket stored what the test just put, `ms` later. */
const later = (ms: number) => new Date(Date.now() + ms);
const OLD = () => later(ORPHAN_AGE_MS + MINUTE);
const em = () => u.t.app.orm.em.fork();
const find = (now = OLD(), storage: Storage = scratch.storage) =>
  findOrphanOriginals(em(), storage, now);
const row = (id: string) => ({
  id,
  accountId: ACCOUNT,
  profileId: null,
  kind: 'photo',
  status: 'waiting' as const,
  type: 'image/png',
  createdAt: new Date(),
  deleteAfter: new Date(Date.now() + 86_400_000),
});
const withRow = async () => {
  const id = uuidv7();
  await em().insert(Upload, row(id));
  await put(originalKey(id));
  return id;
};
const logs = { warn: [] as unknown[][], error: [] as unknown[][] };
const ctxOf = () => {
  const ctx = u.t.app.ctx();
  ctx.log = {
    ...ctx.log,
    warn: (...a: unknown[]) => logs.warn.push(a),
    error: (...a: unknown[]) => logs.error.push(a),
  } as never;
  return ctx;
};

beforeAll(async () => {
  u = await uploadsApp();
  scratch = await createTestStorage(u.t.app.env);
});
beforeEach(async () => {
  logs.warn.length = 0;
  logs.error.length = 0;
  await scratch.storage.removePrefix('uploads/');
});
afterEach(async () => {
  await em().nativeDelete(Upload, {});
  vi.restoreAllMocks();
});
afterAll(async () => {
  await scratch?.drop();
  await u?.close();
});

it('finds the originals with no row that are older than the hook budget plus an hour', async () => {
  const orphan = uuidv7();
  await put(originalKey(orphan));
  await withRow();
  const { orphans: found, originals, rows } = await find();
  expect(found.map((o) => o.id)).toEqual([orphan]);
  expect(found[0]).toMatchObject({ key: originalKey(orphan), bytes: body.byteLength });
  expect(originals).toBe(2);
  expect(rows).toBe(1);
});

it('does not count a young original, at the boundary or one minute short of it', async () => {
  await put(originalKey(uuidv7()));
  expect((await find(later(0))).orphans).toEqual([]);
  expect((await find(later(30_000 + 59 * MINUTE))).orphans).toEqual([]);
  expect((await find(later(30_000 + 60 * MINUTE + 1000))).orphans).toHaveLength(1);
});

it('judges age exactly at the cutoff', async () => {
  const now = new Date();
  const key = originalKey(uuidv7());
  const at = (ms: number) => ({ key, bytes: 1, at: new Date(now.getTime() - ORPHAN_AGE_MS - ms) });
  const listing = (object: ReturnType<typeof at>): Storage => ({
    ...scratch.storage,
    list: async () => [object],
  });
  expect((await find(now, listing(at(0)))).orphans).toEqual([]);
  expect((await find(now, listing(at(1)))).orphans).toHaveLength(1);
});

it('never counts an object with an unparsable time', async () => {
  const key = originalKey(uuidv7());
  const unknown: Storage = {
    ...scratch.storage,
    list: async () => [{ key, bytes: 1, at: new Date('x') }],
  };
  expect((await find(later(10 * ORPHAN_AGE_MS), unknown)).orphans).toEqual([]);
});

it('counts nothing but exact uploads/<id>/original keys', async () => {
  const id = uuidv7();
  for (const key of [
    processedKey(id),
    `uploads/${id}/other`,
    `uploads/${id}/original/extra`,
    'uploads/not-an-id/original',
    `other/${id}/original`,
    `x/${originalKey(id)}`,
  ]) {
    await put(key);
  }
  const listed: Storage = {
    ...scratch.storage,
    list: async () => [{ key: `x/${originalKey(id)}`, bytes: 1, at: new Date(0) }],
  };
  expect((await find(later(10 * ORPHAN_AGE_MS))).orphans).toEqual([]);
  expect((await find(later(10 * ORPHAN_AGE_MS), listed)).orphans).toEqual([]);
});

it('says a database looks wrong only when it has no rows and the bucket has originals', () => {
  expect(looksWrong({ rows: 0, originals: 1 })).toBe(true);
  expect(looksWrong({ rows: 0, originals: 0 })).toBe(false);
  expect(looksWrong({ rows: 1, originals: 5 })).toBe(false);
});

it('removes exactly the listed originals and nothing else', async () => {
  await withRow();
  const orphans2 = [uuidv7(), uuidv7()];
  for (const id of orphans2) await put(originalKey(id));
  const others = [processedKey(uuidv7()), `other/${uuidv7()}/original`, 'uploads/x/original'];
  for (const key of others) await put(key);
  const report = await find();
  expect(report.orphans).toHaveLength(2);
  // A young one, put after the list was made, is not on it and stays.
  const young = originalKey(uuidv7());
  await put(young);
  expect(await removeOrphanOriginals(em(), scratch.storage, report, OLD())).toBe(2);
  for (const id of orphans2) expect(await has(originalKey(id))).toBe(false);
  for (const key of [...others, young]) expect(await has(key)).toBe(true);
  expect((await find()).orphans.map((o) => o.key)).toEqual([young]);
});

it('keeps an original whose row appeared between the list and the removal', async () => {
  await withRow();
  const [a, b] = [uuidv7(), uuidv7()];
  await put(originalKey(a));
  await put(originalKey(b));
  const report = await find();
  await em().insert(Upload, row(a));
  expect(await removeOrphanOriginals(em(), scratch.storage, report, OLD())).toBe(1);
  expect(await has(originalKey(a))).toBe(true);
  expect(await has(originalKey(b))).toBe(false);
});

it('keeps an original that is younger than the guard when it is asked again', async () => {
  await withRow();
  const id = uuidv7();
  await put(originalKey(id));
  const report = await find();
  // The object was rewritten after the list: the bucket now gives it a new time.
  const fresh: Storage = {
    ...scratch.storage,
    list: async (prefix) =>
      (await scratch.storage.list(prefix)).map((o) => ({ ...o, at: new Date() })),
  };
  expect(await removeOrphanOriginals(em(), fresh, report, new Date())).toBe(0);
  expect(await has(originalKey(id))).toBe(true);
});

it('refuses to remove anything when the uploads table is empty but the bucket has originals', async () => {
  const id = uuidv7();
  await put(originalKey(id));
  const report = await find();
  expect(report.orphans).toHaveLength(1);
  expect(looksWrong(report)).toBe(true);
  await expect(removeOrphanOriginals(em(), scratch.storage, report, OLD())).rejects.toThrow(
    'uploads table is empty',
  );
  expect(await has(originalKey(id))).toBe(true);
});

it('asks the table again, so a report that claims rows cannot skip the refusal', async () => {
  const id = uuidv7();
  await put(originalKey(id));
  const report = {
    orphans: [{ id, key: originalKey(id), bytes: 1, at: new Date(0) }],
    originals: 1,
    rows: 5,
  };
  await expect(removeOrphanOriginals(em(), scratch.storage, report, OLD())).rejects.toThrow(
    'uploads table is empty',
  );
  expect(await has(originalKey(id))).toBe(true);
});

it('removes only what is listed even when the listed key is not an original', async () => {
  await withRow();
  const id = uuidv7();
  await put(processedKey(id));
  const report = {
    orphans: [{ id, key: processedKey(id), bytes: 1, at: new Date(0) }],
    originals: 2,
    rows: 1,
  };
  expect(await removeOrphanOriginals(em(), scratch.storage, report, OLD())).toBe(0);
  expect(await has(processedKey(id))).toBe(true);
});

it('counts in one log line when there are orphans, and removes nothing', async () => {
  await withRow();
  const ids = [uuidv7(), uuidv7()];
  for (const id of ids) await put(originalKey(id));
  const ctx = ctxOf();
  await countOrphanOriginals(ctx, scratch.storage, OLD());
  expect(logs.warn).toHaveLength(1);
  expect(logs.warn[0]?.[0]).toEqual({ orphans: 2 });
  expect(String(logs.warn[0]?.[1])).toContain('ape uploads orphans');
  expect(logs.error).toEqual([]);
  for (const id of ids) expect(await has(originalKey(id))).toBe(true);
});

it('is silent when there is nothing to count, and a young original is not counted', async () => {
  await withRow();
  await put(originalKey(uuidv7()));
  await countOrphanOriginals(ctxOf(), scratch.storage);
  expect(logs.warn).toEqual([]);
  expect(logs.error).toEqual([]);
});

it('logs an error from the count instead of throwing it', async () => {
  const down: Storage = { ...scratch.storage, list: () => Promise.reject(new Error('down')) };
  await expect(countOrphanOriginals(ctxOf(), down)).resolves.toBeUndefined();
  expect(logs.error).toHaveLength(1);
  expect(logs.warn).toEqual([]);
});

it('counts in the daily retention, and the expired uploads still go when the count fails', async () => {
  const days = {
    sessionLog: 90,
    aiPayloads: 30,
    notifications: 90,
    exports: 7,
    events: 761,
    audit: 2557,
  };
  const id = uuidv7();
  await em().insert(Upload, { ...row(id), deleteAfter: new Date(Date.now() - 1000) });
  const retention = em();
  // The count's last step asks the table for its rows: make that fail.
  vi.spyOn(retention, 'count').mockRejectedValueOnce(new Error('the database is down'));
  await onRetention.call(u.t.app, { ...ctxOf(), em: retention }, days);
  expect(logs.error).toHaveLength(1);
  expect(await em().count(Upload, { id })).toBe(0);
});
