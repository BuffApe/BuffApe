import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EventName } from './events.ts';
import { type Metric, metricSql } from './metrics.ts';
import { numbered, postgresStore, schema } from './store.ts';

const range = { from: new Date('2026-12-01T00:00:00Z'), to: '2026-12-08T00:00:00Z' };
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('metricSql', () => {
  it('refuses an unknown kind or a missing event with a clear error, before any SQL', () => {
    const bad = (metric: unknown) => () => metricSql(metric as Metric, 'sqlite', range);
    expect(bad({ kind: 'median', event: 'studio_opened' })).toThrow('unknown metric kind: median');
    for (const kind of ['count', 'breakdown', 'trend'])
      expect(bad({ kind, by: 'ok' })).toThrow(`metric needs an event: ${kind}`);
    expect(bad({ kind: 'people' })).not.toThrow();
  });

  it('numbers the placeholders for Postgres and keeps `?` for SQLite, the range first', () => {
    const metric = { kind: 'breakdown', event: 'check_finished', by: 'kind' } as const;
    const pg = metricSql(metric, 'postgres', range);
    expect(pg.params).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2026-12-08T00:00:00.000Z',
      'kind',
      'check_finished',
    ]);
    expect(flat(pg.text)).toContain('where e.at >= $1 and e.at < $2');
    expect(flat(pg.text)).toContain(
      'select props->>($3::text) as value, count(*) as count from ev where name = $4 group by 1',
    );
    expect(pg.text).not.toContain('?');
    const lite = metricSql(metric, 'sqlite', range);
    expect(lite.params[2]).toBe('$.kind');
    expect(flat(lite.text)).toContain('select json_extract(props, ?) as value');
    expect(lite.text).not.toContain('$');
  });

  it("writes each dialect's day, and a funnel's steps in order", () => {
    const trend = { kind: 'trend', event: 'studio_opened' } as const;
    expect(metricSql(trend, 'postgres', range).text).toContain(
      `to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day`,
    );
    expect(metricSql(trend, 'sqlite', range).text).toContain('substr(at, 1, 10) as day');
    const steps: EventName[] = ['create_finished', 'preview_started'];
    const funnel = metricSql({ kind: 'funnel', steps }, 'postgres', range);
    expect(funnel.params.slice(2)).toEqual(steps);
    expect(flat(funnel.text)).toContain('ev.at > p.at where ev.name = $4');
    expect(flat(funnel.text)).toContain(
      'select (select count(*) from s0) as s0, (select count(*) from s1) as s1',
    );
  });

  it('refuses an event the list does not hold, a property the event lacks, and an empty funnel', () => {
    expect(() =>
      metricSql({ kind: 'count', event: 'page_viewed' as EventName }, 'sqlite', range),
    ).toThrow('Unknown event: page_viewed');
    expect(() =>
      metricSql({ kind: 'funnel', steps: ['toString' as EventName] }, 'sqlite', range),
    ).toThrow('Unknown event');
    expect(() =>
      metricSql({ kind: 'breakdown', event: 'change_merged', by: 'path' }, 'sqlite', range),
    ).toThrow('change_merged has no property path');
    expect(() => metricSql({ kind: 'funnel', steps: [] }, 'sqlite', range)).toThrow(
      'A funnel needs a step',
    );
  });
});

describe('the stores', () => {
  it("write each dialect's tables, and pass a Postgres client's rows through", async () => {
    expect(flat(schema('postgres').join(' '))).toContain(
      'at timestamptz not null, props jsonb not null',
    );
    expect(flat(schema('sqlite').join(' '))).toContain('at text not null, props text not null');
    expect(numbered('a = ? and b = ?', 'postgres')).toBe('a = $1 and b = $2');
    const calls: unknown[] = [];
    const store = postgresStore({
      query: async (text, params) => {
        calls.push([text, params]);
        return { rows: [{ n: '1' }] };
      },
    });
    expect(await store.query('select 1')).toEqual([{ n: '1' }]);
    expect(calls).toEqual([['select 1', []]]);
  });

  it('leave SQLite out of the main entry: only `./sqlite` imports it', () => {
    const src = import.meta.dirname;
    const loads = readdirSync(src).filter(
      (f) =>
        !f.endsWith('.test.ts') &&
        readFileSync(join(src, f), 'utf8').includes("from 'node:sqlite'"),
    );
    expect(loads).toEqual(['sqlite.ts']);
    expect(readFileSync(join(src, 'index.ts'), 'utf8')).not.toContain('sqlite');
  });
});
