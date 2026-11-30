import { nextTick } from './jobs.ts';
import type { EventDef, JobDef } from './module.ts';

// What a package's events and jobs say, checked at start: an event declares its subject and props
// only; a job's `every` is a cron pattern, `tries` a whole number, and `on` an event some
// composed package declares. Subscribers are indexed by event, so `emit` reads one list.

const EVENT_FIELDS = new Set(['subject', 'props']);

/** Refuse an event declared in the shape before subjects (props at the top), naming the fix. */
export function checkEvent(name: string, def: EventDef, owner: string): void {
  const stray = Object.keys(def).filter((field) => !EVENT_FIELDS.has(field));
  if (stray.length > 0) {
    throw new Error(
      `Event "${name}" of "${owner}" declares ${stray.map((s) => `"${s}"`).join(', ')}: an event declares its subject and props, as { ${name}: { subject: 'note', props: { ${stray[0]}: … } } }.`,
    );
  }
}

/** Refuse a job whose schedule, tries or event can't work. */
export function checkJob(job: JobDef, owner: string, events: ReadonlyMap<string, EventDef>) {
  if (job.every !== undefined) {
    try {
      nextTick(job.every);
    } catch {
      throw new Error(
        `Job "${job.name}" of "${owner}" runs every "${job.every}", which isn't a cron pattern (e.g. '30 3 * * *', in UTC).`,
      );
    }
  }
  if (job.tries !== undefined && !(Number.isInteger(job.tries) && job.tries >= 1)) {
    throw new Error(
      `Job "${job.name}" of "${owner}" has tries ${job.tries}: a whole number, 1 or more.`,
    );
  }
  if (job.on !== undefined && !events.has(job.on)) {
    throw new Error(
      `Job "${job.name}" of "${owner}" runs on "${job.on}", which no composed package declares: fix the name, or add the package that declares it.`,
    );
  }
}

/** The subscribers of each event (jobs with `on`), in composition order. */
export function subscribersOf(jobs: Iterable<JobDef>): ReadonlyMap<string, readonly JobDef[]> {
  const index = new Map<string, JobDef[]>();
  for (const job of jobs) {
    if (job.on === undefined) continue;
    index.set(job.on, [...(index.get(job.on) ?? []), job]);
  }
  return index;
}
