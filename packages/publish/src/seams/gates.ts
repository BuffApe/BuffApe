// A window on a live record (the seam): a piece shows a live record only for a while, without
// taking it down (a campaign page before its start and after its end). Each gate reads the record's
// live fields and gives its window; outside it, the record's path answers not found, or once the
// window has ended a temporary redirect (302) to where the gate says, and the sitemap leaves it
// out. Read on every public page and sitemap row, so a gate is a plain function: no reads.
import { type App, registry } from '@buffcore/server';

/** Where a record leads once its window has ended: a path in its language, or a record. */
export type GateTarget = { path: string } | { itemId: string };

/** When a record is shown: from `start` (null: at once) until `end` (null: always). */
export interface PageWindow {
  start: Date | null;
  end: Date | null;
  /** Where its path leads after `end`; null answers not found. */
  after: GateTarget | null;
}

/** What a gate reads: a live record's kind and its fields. */
export interface GatedRecord {
  kind: string;
  fields: Readonly<Record<string, unknown>>;
}

/** A gate: the record's window, or null when it has none. */
export type PageGate = (record: GatedRecord) => PageWindow | null;

/** The gates, by a key of the adder's choosing (`<key>.<name>`). */
export const pageGates = registry<PageGate>('publish.gates');

/** A record at `now`: shown (until when, if it ends), not yet shown (until when), or ended. */
export type Shown =
  | { state: 'shown'; until: Date | null }
  | { state: 'before'; from: Date }
  | { state: 'ended'; after: GateTarget | null };

/** A gate's window; a gate that throws gives none (the record is shown) and is logged. */
function windowOf(app: App, key: string, gate: PageGate, record: GatedRecord) {
  try {
    return gate(record);
  } catch (error) {
    app.log.warn({ err: error, gate: key }, 'page gate failed; the record is shown');
    return null;
  }
}

/** Whether every gate shows `record` at `now`; the first that hides it answers. */
export function shownAt(app: App, record: GatedRecord, now = new Date()): Shown {
  let until: Date | null = null;
  for (const [key, gate] of pageGates.entries(app)) {
    const window = windowOf(app, key, gate, record);
    if (!window) continue;
    if (window.start && now < window.start) return { state: 'before', from: window.start };
    if (window.end && now >= window.end) return { state: 'ended', after: window.after };
    if (window.end && (!until || window.end < until)) until = window.end;
  }
  return { state: 'shown', until };
}

/** When a record's state next changes on its own: its start ahead, or its end; else null. */
export const nextChange = (shown: Shown): Date | null =>
  shown.state === 'before' ? shown.from : shown.state === 'shown' ? shown.until : null;
