import type { MikroORM } from '@mikro-orm/postgresql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrm } from './orm.ts';
import { matchText, searchConfig } from './search.ts';
import { createTestDatabase } from './testing.ts';

describe('searchConfig', () => {
  it('maps a locale to its language configuration, and falls back to simple', () => {
    expect(searchConfig('en')).toBe('english');
    expect(searchConfig('es-US')).toBe('spanish');
    expect(searchConfig('pt_BR')).toBe('portuguese');
    expect(searchConfig('FR-ca')).toBe('french');
    expect(searchConfig('nb-NO')).toBe('norwegian');
    expect(searchConfig('vi')).toBe('simple');
    expect(searchConfig('zh-Hans')).toBe('simple');
    expect(searchConfig('')).toBe('simple');
    expect(searchConfig('constructor')).toBe('simple');
  });
});

describe('matchText', () => {
  it('matches columns by trigram, so an index can serve them', () => {
    const m = matchText({ columns: ['u.name', 'u.email'], q: 'Ana', locale: 'es-US' });
    expect(m.sql).toBe('(u.name::text ilike ? or u.email::text ilike ?)');
    expect(m.params).toEqual(['%Ana%', '%Ana%']);
  });

  it('matches words by full text in the locale’s language', () => {
    const m = matchText({
      columns: ['k.key'],
      words: ['k.title', 'k.body'],
      q: 'tip',
      locale: 'es',
    });
    expect(m.sql).toBe(
      "(k.key::text ilike ? or to_tsvector('spanish', concat_ws(' ', k.title, k.body)) @@ websearch_to_tsquery('spanish', ?))",
    );
    expect(m.params).toEqual(['%tip%', 'tip']);
    expect(matchText({ columns: [], words: ['body'], q: 'tip', locale: 'vi' })).toEqual({
      sql: "(to_tsvector('simple', concat_ws(' ', body)) @@ websearch_to_tsquery('simple', ?))",
      params: ['tip'],
    });
  });

  it('trims q, and matches everything when it is empty', () => {
    expect(matchText({ columns: ['name'], q: '  lee ', locale: 'en' }).params).toEqual(['%lee%']);
    expect(matchText({ columns: ['name'], q: '   ', locale: 'en' })).toEqual({
      sql: 'true',
      params: [],
    });
  });

  it('escapes LIKE wildcards in q and keeps q out of the SQL text', () => {
    const m = matchText({ columns: ['name'], q: `100%_\\ '; drop table x; --`, locale: 'en' });
    expect(m.params[0]).toBe(`%100\\%\\_\\\\ '; drop table x; --%`);
    expect(m.sql).not.toContain('drop');
  });

  it('refuses columns that are not plain column names', () => {
    for (const bad of ['name; drop table x', "name' or '1'='1", 'u.name::text', '']) {
      expect(() => matchText({ columns: [bad], q: 'a', locale: 'en' })).toThrow(/column names/);
      expect(() => matchText({ columns: ['ok'], words: [bad], q: 'a', locale: 'en' })).toThrow(
        /column names/,
      );
    }
    expect(() => matchText({ columns: [], q: 'a', locale: 'en' })).toThrow(/column names/);
  });
});

describe('matchText on Postgres', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let orm: MikroORM;

  beforeAll(async () => {
    db = await createTestDatabase();
    orm = await createOrm({ url: db.url, entities: [] });
    await orm.em.execute('create extension if not exists pg_trgm');
    await orm.em.execute('create extension if not exists citext');
    await orm.em.execute(
      'create table people (name text not null, email citext not null, bio text not null)',
    );
    await orm.em.execute(
      `insert into people values
        ('Ana García', 'ana@example.test', 'Le gusta correr'),
        ('Mia Member', 'mia.member@example.test', 'Reads a lot'),
        ('Veloz', 'veloz@example.test', 'Es una corredora rápida'),
        ('100% Real', 'real_100@example.test', ''),
        ('Olivia Owner', 'olivia@example.test', 'Running every day')`,
    );
  });

  afterAll(async () => {
    await orm?.close();
    await db?.drop();
  });

  const find = async (input: { q: string; locale?: string; words?: string[] }) => {
    const m = matchText({
      columns: ['name', 'email'],
      ...(input.words ? { words: input.words } : {}),
      q: input.q,
      locale: input.locale ?? 'en',
    });
    const rows = await orm.em
      .fork()
      .execute<{ name: string }[]>(
        `select name from people where ${m.sql} order by name`,
        m.params,
      );
    return rows.map((r) => r.name);
  };

  it('finds partial names and emails without caring about case', async () => {
    expect(await find({ q: 'MEMB' })).toEqual(['Mia Member']);
    expect(await find({ q: 'veloz@exa' })).toEqual(['Veloz']);
    expect(await find({ q: '' })).toHaveLength(5);
    expect(await find({ q: 'nobody' })).toEqual([]);
  });

  it('treats % and _ as plain characters', async () => {
    expect(await find({ q: '100%' })).toEqual(['100% Real']);
    expect(await find({ q: 'r_al' })).toEqual([]);
  });

  it('finds word forms in the reader’s language', async () => {
    const words = ['bio'];
    // "corredor" is in no bio; Spanish stemming links it to "corredora" (but not to "correr").
    expect(await find({ q: 'corredor', locale: 'es', words })).toEqual(['Veloz']);
    expect(await find({ q: 'corredor', locale: 'en', words })).toEqual([]);
    expect(await find({ q: 'run', locale: 'en', words })).toEqual(['Olivia Owner']);
    expect(await find({ q: 'gusta or reads', locale: 'es', words })).toEqual([
      'Ana García',
      'Mia Member',
    ]);
    expect(await find({ q: 'corredor -rápida', locale: 'es', words })).toEqual([]);
  });
});
