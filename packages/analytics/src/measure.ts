// Runs a metric on a store and gives the same answer whichever store it is: counts as numbers,
// property values as text (`true`/`false` for flags), every day of the range in a trend.
import { EVENTS, type EventName } from './events.ts';
import { type Metric, metricSql, type Range } from './metrics.ts';
import type { Row, Store } from './store.ts';

export type Measured =
  | { kind: 'count' | 'people'; value: number }
  | { kind: 'breakdown'; rows: { value: string; count: number }[] }
  | { kind: 'funnel'; steps: { event: EventName; people: number }[] }
  | { kind: 'trend'; days: { day: string; value: number }[] };

const DAY_MS = 86_400_000;

/** The UTC days the range touches, oldest first. */
export function rangeDays(range: Range): string[] {
  const from = new Date(range.from).getTime();
  const to = new Date(range.to).getTime();
  const days: string[] = [];
  for (let t = from - (from % DAY_MS); t < to; t += DAY_MS)
    days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}

/**
 * A property's value as text (the check holds every declared property present): SQLite gives a
 * flag as 1 or 0, Postgres as `true` or `false`.
 */
function text(value: unknown, flag: boolean): string {
  if (flag && (value === 1 || value === 0)) return value === 1 ? 'true' : 'false';
  return String(value);
}

function breakdown(rows: Row[], event: EventName, by: string) {
  const props: Record<string, { kind: string }> = EVENTS[event].props;
  const flag = props[by]?.kind === 'flag';
  return rows
    .map((r) => ({ value: text(r.value, flag), count: Number(r.count) }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** The metric's answer on the store, over the range. */
export async function measure(store: Store, metric: Metric, range: Range): Promise<Measured> {
  const { text: sql, params } = metricSql(metric, store.dialect, range);
  const rows = await store.query(sql, params);
  // Count, people and funnel statements always answer one row.
  const one = rows[0] as Row;
  switch (metric.kind) {
    case 'count':
    case 'people':
      return { kind: metric.kind, value: Number(one.value) };
    case 'breakdown':
      return { kind: 'breakdown', rows: breakdown(rows, metric.event, metric.by) };
    case 'funnel':
      return {
        kind: 'funnel',
        steps: metric.steps.map((event, i) => ({ event, people: Number(one[`s${i}`]) })),
      };
    case 'trend': {
      const found = new Map(rows.map((r) => [String(r.day), Number(r.value)]));
      const days = rangeDays(range).map((day) => ({ day, value: found.get(day) ?? 0 }));
      return { kind: 'trend', days };
    }
  }
}
