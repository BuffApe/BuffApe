// `ape uploads orphans`: lists the originals no row names, and `--remove` deletes exactly that list.
import { uuidv7 } from '@buffcore/db';
import { uploadsModule } from '@buffcore/modules/uploads';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import type { Storage } from '@buffcore/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uploadsOrphans } from './commands/uploads-orphans.ts';

const HOUR = 3_600_000;
const NOW = new Date('2026-11-24T12:00:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const original = (id: string) => `uploads/${id}/original`;

/** A bucket in memory: `onList` runs on each listing, to let the world change between two. */
function bucket() {
  const objects = new Map<string, { bytes: number; at: Date }>();
  const store = {
    onList: (_prefix: string) => Promise.resolve(),
    removed: [] as string[],
    put: (key: string, bytes: number, at: Date) => void objects.set(key, { bytes, at }),
    has: (key: string) => objects.has(key),
    storage: {
      list: async (prefix: string) => {
        await store.onList(prefix);
        return [...objects]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, o]) => ({ key, ...o }));
      },
      remove: async (key: string) => {
        store.removed.push(key);
        objects.delete(key);
      },
    } as unknown as Storage,
  };
  return store;
}

describe('ape uploads orphans', () => {
  let t: TestApp;
  let files: ReturnType<typeof bucket>;
  const lines: string[] = [];
  const run = (options: { remove?: boolean } = {}) =>
    uploadsOrphans(options, {
      open: async () => ({ ...t.app, close: async () => undefined }),
      storage: () => files.storage,
      now: () => NOW,
      log: (line) => void lines.push(line),
    });
  const sql = (query: string, params: unknown[] = []) => t.app.orm.em.fork().execute(query, params);
  const addRow = (id: string) =>
    sql(
      `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
       values (?, ?, 'photo', 'ready', 'image/png', now(), now() + interval '7 days')`,
      [id, uuidv7()],
    );

  beforeAll(async () => {
    t = await createTestApp({ modules: [uploadsModule({ kinds: {} })] });
  }, 120_000);
  afterAll(() => t.close());
  beforeEach(async () => {
    lines.length = 0;
    files = bucket();
    await sql('delete from uploads');
  });

  /** A bucket with one upload that has a row, and orphans of 5 and 50 hours. */
  async function setup() {
    const kept = uuidv7();
    await addRow(kept);
    files.put(original(kept), 10, ago(100));
    const [a, b] = [uuidv7(), uuidv7()];
    files.put(original(a), 1234, ago(5));
    files.put(original(b), 99, ago(50));
    return { kept, a, b };
  }

  it('lists the orphans with id, age and size, and a total, and removes nothing', async () => {
    const { a, b } = await setup();
    await run();
    expect(lines[0]).toContain(b);
    expect(lines[0]).toMatch(/2 d/);
    expect(lines[1]).toContain(a);
    expect(lines[1]).toMatch(/5 h/);
    expect(lines[1]).toMatch(/1[,.\s]?234 B/);
    expect(lines.join('\n')).toMatch(/2 originals|2 originales/);
    expect(lines.join('\n')).toMatch(/1[,.\s]?333 B/);
    expect(lines.join('\n')).toContain('--remove');
    expect(files.removed).toEqual([]);
  });

  it('says so when there is nothing, and does not count a young original or a rowed one', async () => {
    const kept = uuidv7();
    await addRow(kept);
    files.put(original(kept), 1, ago(500));
    files.put(original(uuidv7()), 1, new Date(NOW.getTime() - 59 * 60_000));
    await run({ remove: true });
    expect(lines).toHaveLength(1);
    expect(files.removed).toEqual([]);
  });

  it('removes exactly the listed originals, after saying how many', async () => {
    const { kept, a, b } = await setup();
    const processed = `uploads/${uuidv7()}/processed`;
    const young = original(uuidv7());
    const elsewhere = `other/${uuidv7()}/original`;
    files.put(processed, 1, ago(500));
    files.put(young, 1, ago(0.5));
    files.put(elsewhere, 1, ago(500));
    await run({ remove: true });
    expect(files.removed.sort()).toEqual([original(a), original(b)].sort());
    for (const key of [original(kept), processed, young, elsewhere])
      expect(files.has(key)).toBe(true);
    const out = lines.join('\n');
    expect(out).toMatch(/Removing 2|Eliminando 2/);
    expect(out).toMatch(/Removed 2|eliminaron 2/);
    expect(
      out.indexOf('Removing') >= 0 ? out.indexOf('Removing') : out.indexOf('Eliminando'),
    ).toBeLessThan(out.search(/Removed 2|eliminaron 2/));
  });

  it('keeps an original whose row appeared after the list was made', async () => {
    const { a, b } = await setup();
    files.onList = async (prefix) => {
      if (prefix === `uploads/${a}/`) await addRow(a);
    };
    await run({ remove: true });
    expect(files.removed).toEqual([original(b)]);
    expect(files.has(original(a))).toBe(true);
    expect(lines.join('\n')).toMatch(/Removed 1\b|eliminó 1\b/);
  });

  it('keeps an original that is younger than the guard when it is checked again', async () => {
    const { a, b } = await setup();
    let listings = 0;
    files.onList = async () => {
      if (++listings === 2) files.put(original(a), 1234, ago(0));
    };
    await run({ remove: true });
    expect(files.removed).toEqual([original(b)]);
  });

  it('refuses to remove, and says why, when the uploads table is empty but the bucket has originals', async () => {
    const [a, b] = [uuidv7(), uuidv7()];
    files.put(original(a), 1, ago(500));
    files.put(original(b), 1, ago(500));
    await expect(run({ remove: true })).rejects.toThrow(/no rows|no tiene filas/);
    expect(files.removed).toEqual([]);
    expect(lines).toEqual([]);
    // Listing alone still prints, and says the database looks wrong.
    await run();
    expect(lines.join('\n')).toMatch(/looks wrong|parece equivocada/);
    expect(lines.join('\n')).toContain(a);
    expect(files.removed).toEqual([]);
  });

  it('is quiet about a wrong database when the bucket has no originals either', async () => {
    await run({ remove: true });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/wrong|equivocada/);
  });
});
