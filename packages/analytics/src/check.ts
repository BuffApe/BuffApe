// The batch check (contract 3), run by both the sender and the home: an event the list doesn't
// hold, or one with a missing or bad property, is dropped and counted, never an error. A property
// the list doesn't declare (a newer sender's) is left out and the event kept.
import { EVENTS, type Prop, rangeLabels, SURFACES, type UsageEvent } from './events.ts';

/** The most events one batch carries; the rest are dropped. */
export const MAX_BATCH = 100;

export interface CheckedBatch {
  events: UsageEvent[];
  accepted: number;
  dropped: number;
}

// A release, or the one pre-release shape BuffCore tags (scripts/stranger.mjs): never free text.
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}(-stranger\.\d{14})?$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const INSTALL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether a value is one the property's kind allows. */
export function validValue(prop: Prop, value: unknown): boolean {
  switch (prop.kind) {
    case 'choice':
      return typeof value === 'string' && prop.values.includes(value);
    case 'range':
      return typeof value === 'string' && rangeLabels(prop.bounds).includes(value);
    case 'flag':
      return typeof value === 'boolean';
    case 'count':
      return Number.isSafeInteger(value) && (value as number) >= 0;
    case 'version':
      return typeof value === 'string' && VERSION.test(value);
    case 'install':
      return typeof value === 'string' && INSTALL.test(value);
  }
}

/**
 * An ISO time in UTC that is a real date: reading it back gives the same instant, so an
 * impossible day such as 30 February (which `Date` rolls over to March) is dropped.
 */
export function validAt(at: unknown): at is string {
  const found = typeof at === 'string' ? AT.exec(at) : null;
  if (!found) return false;
  const time = Date.parse(at as string);
  // The same instant written in full: milliseconds padded to three digits.
  const full = `${(at as string).slice(0, 19)}.${(found[1] ?? '.').slice(1).padEnd(3, '0')}Z`;
  return !Number.isNaN(time) && new Date(time).toISOString() === full;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The event as the list allows it, or null when it must be dropped. */
export function checkEvent(value: unknown): UsageEvent | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !Object.hasOwn(EVENTS, value.name))
    return null;
  if (!validAt(value.at) || !isRecord(value.props)) return null;
  const given = value.props;
  if (!(SURFACES as readonly unknown[]).includes(given.surface)) return null;
  const props: Record<string, unknown> = { surface: given.surface };
  const declared: Record<string, Prop> = EVENTS[value.name as keyof typeof EVENTS].props;
  for (const [key, prop] of Object.entries(declared)) {
    if (!Object.hasOwn(given, key) || !validValue(prop, given[key])) return null;
    props[key] = given[key];
  }
  return { name: value.name, at: value.at, props } as UsageEvent;
}

/** Checks a batch: at most `MAX_BATCH` events, each against the list. */
export function checkBatch(events: unknown): CheckedBatch {
  const all = Array.isArray(events) ? events : [];
  const kept = all.slice(0, MAX_BATCH).flatMap((event) => checkEvent(event) ?? []);
  return { events: kept, accepted: kept.length, dropped: all.length - kept.length };
}
