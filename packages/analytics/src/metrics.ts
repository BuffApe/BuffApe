// Metrics as data: a plain description becomes one SQL statement per dialect, with the date range
// (from inclusive, to exclusive) as parameters. A person is an install ID with its merges
// resolved: an ID merged into another counts as that one.
import { EVENTS, type EventName } from './events.ts';
import { type Dialect, EVENTS_TABLE, MERGES_TABLE, numbered, type Statement } from './store.ts';

export type Metric =
  /** How many times the event happened. */
  | { kind: 'count'; event: EventName }
  /** How many people did anything, or the event when one is named. */
  | { kind: 'people'; event?: EventName }
  /** How many times the event happened, by the values of one of its properties. */
  | { kind: 'breakdown'; event: EventName; by: string }
  /** How many people did each step, every step after the one before it. */
  | { kind: 'funnel'; steps: readonly EventName[] }
  /** How many times the event happened each UTC day. */
  | { kind: 'trend'; event: EventName };

/** A date range: `from` inclusive, `to` exclusive. */
export interface Range {
  from: Date | string;
  to: Date | string;
}

// Each event in the range, with its person.
const EV = `with ev as (select coalesce(m.to_id, e.install) as person, e.name, e.at, e.props
  from ${EVENTS_TABLE} e left join ${MERGES_TABLE} m on m.from_id = e.install
  where e.at >= ? and e.at < ?)`;

const DAY: Record<Dialect, string> = {
  sqlite: 'substr(at, 1, 10)',
  postgres: `to_char(at at time zone 'UTC', 'YYYY-MM-DD')`,
};
const PROP: Record<Dialect, string> = {
  sqlite: 'json_extract(props, ?)',
  postgres: 'props->>(?::text)',
};

function known(event: string): void {
  if (!Object.hasOwn(EVENTS, event)) throw new Error(`Unknown event: ${event}`);
}

/** The property's name, when the event carries it (`surface` is on every one). */
function property(event: EventName, by: string): string {
  if (by !== 'surface' && !Object.hasOwn(EVENTS[event].props, by))
    throw new Error(`${event} has no property ${by}`);
  return by;
}

function funnel(steps: readonly EventName[]): Statement {
  if (!steps.length) throw new Error('A funnel needs a step');
  const parts = steps.map((_, i) =>
    i === 0
      ? `s0 as (select person, min(at) as at from ev where name = ? group by person)`
      : `s${i} as (select ev.person, min(ev.at) as at from ev join s${i - 1} p
          on p.person = ev.person and ev.at > p.at where ev.name = ? group by ev.person)`,
  );
  const counts = steps.map((_, i) => `(select count(*) from s${i}) as s${i}`);
  return { text: `${EV}, ${parts.join(', ')} select ${counts.join(', ')}`, params: [...steps] };
}

const KINDS: readonly Metric['kind'][] = ['count', 'people', 'breakdown', 'funnel', 'trend'];

/** The metric's statement, before placeholders are numbered (range values not included). */
function statement(metric: Metric, dialect: Dialect): Statement {
  // A plain-JS caller can pass any shape: say what is wrong before any SQL is built.
  const { kind, event } = metric as { kind: unknown; event?: unknown };
  if (!KINDS.includes(kind as Metric['kind'])) throw new Error(`unknown metric kind: ${kind}`);
  if (kind !== 'funnel' && kind !== 'people' && event === undefined)
    throw new Error(`metric needs an event: ${kind}`);
  if (metric.kind === 'funnel') {
    for (const step of metric.steps) known(step);
    return funnel(metric.steps);
  }
  if (metric.event !== undefined) known(metric.event);
  switch (metric.kind) {
    case 'count':
      return {
        text: `${EV} select count(*) as value from ev where name = ?`,
        params: [metric.event],
      };
    case 'people':
      return metric.event === undefined
        ? { text: `${EV} select count(distinct person) as value from ev`, params: [] }
        : {
            text: `${EV} select count(distinct person) as value from ev where name = ?`,
            params: [metric.event],
          };
    case 'breakdown': {
      const by = property(metric.event, metric.by);
      return {
        text: `${EV} select ${PROP[dialect]} as value, count(*) as count from ev where name = ?
          group by 1`,
        params: [dialect === 'sqlite' ? `$.${by}` : by, metric.event],
      };
    }
    case 'trend':
      return {
        text: `${EV} select ${DAY[dialect]} as day, count(*) as value from ev where name = ?
          group by 1 order by 1`,
        params: [metric.event],
      };
  }
}

const instant = (value: Date | string) => new Date(value).toISOString();

/** The metric as one SQL statement for the dialect, the range first among its parameters. */
export function metricSql(metric: Metric, dialect: Dialect, range: Range): Statement {
  const { text, params } = statement(metric, dialect);
  return {
    text: numbered(text, dialect),
    params: [instant(range.from), instant(range.to), ...params],
  };
}
