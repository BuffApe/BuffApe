// The sample shown at the usage ask and by `ape usage sample`: a few events with made-up values,
// built from the declarations, so it always shows what the list can send (never what `NOT_SENT_YET` names).
import { EVENTS, type EventName, type Prop, rangeLabels, type UsageEvent } from './events.ts';

/** The events the sample shows: only events that are sent, with values that are sent. */
export const SAMPLE_EVENTS: readonly EventName[] = [
  'studio_opened',
  'preview_started',
  'change_merged',
];

/** A made-up value of the property's kind. */
export function sampleValue(prop: Prop, version = '1.0.0'): unknown {
  switch (prop.kind) {
    case 'choice':
      return prop.values[0];
    case 'range':
      return rangeLabels(prop.bounds)[1];
    case 'flag':
      return true;
    case 'count':
      return 24;
    case 'version':
      return version;
    case 'install':
      return '00000000-0000-4000-8000-000000000000';
  }
}

/** About three example events, as a batch would carry them. */
export function sampleEvents(options: { version?: string; at?: Date } = {}): UsageEvent[] {
  const at = (options.at ?? new Date()).toISOString();
  return SAMPLE_EVENTS.map((name) => {
    const props: Record<string, unknown> = { surface: 'studio' };
    for (const [key, prop] of Object.entries<Prop>(EVENTS[name].props))
      props[key] = sampleValue(prop, options.version);
    return { name, at, props } as UsageEvent;
  });
}
