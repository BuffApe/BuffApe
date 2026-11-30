import type { RouteDef } from '@buffcore/contracts';
import { checkEvent, checkJob, subscribersOf } from './composition-jobs.ts';
import type { FoundRoute } from './doors.ts';
import type { EventDef, JobDef, ModuleManifest } from './module.ts';
import { routeNameProblems } from './route-names.ts';

// What packages name: each table, route path, event and job has one owner, checked at start
// (before, the last one listed silently won). The routes, jobs and events are indexed here, so
// nothing scans the package list per call.

export interface NamesIndex {
  /** Every route by its key, `<package>.<name>`: its name at every door. */
  actions: ReadonlyMap<string, FoundRoute>;
  /** Every route by its schema, with the package that serves it, in composition order. */
  routes: ReadonlyMap<RouteDef, FoundRoute>;
  /** Declared intake routes by METHOD and matched path, indexed once at composition. */
  intakeRoutes: ReadonlyMap<string, FoundRoute>;
  jobs: ReadonlyMap<string, JobDef>;
  events: ReadonlyMap<string, EventDef>;
  /** The jobs that run on each event (`on`), in composition order. */
  subscribers: ReadonlyMap<string, readonly JobDef[]>;
  /** Each job's package, by the job's name. */
  jobOwners: ReadonlyMap<string, string>;
}

/** A name's owner, once: a second owner stops the start, naming both. */
function owners(what: string, fix: string) {
  const seen = new Map<string, string>();
  return (name: string, owner: string) => {
    const prior = seen.get(name);
    if (prior === owner)
      throw new Error(`${what} "${name}" is declared twice by "${owner}". ${fix}`);
    if (prior) {
      throw new Error(`${what} "${name}" is declared by "${prior}" and "${owner}". ${fix}`);
    }
    seen.set(name, owner);
  };
}

/** An entity's table: its `tableName`, else its name. */
export const tableOf = (entity: unknown): string => {
  const meta = (entity as { meta?: { tableName?: string; className?: string } }).meta;
  return meta?.tableName ?? meta?.className ?? String(entity);
};

/** Fastify treats `/a/:id` and `/a/:key` as one path. */
const pathOf = (route: RouteDef) => `${route.method} ${route.path.replace(/:[^/]+/g, ':')}`;

/**
 * Index the packages' routes, jobs, events and subscribers, refusing any name with two owners, and
 * an event or a job that can't work (`composition-jobs.ts`).
 */
export function indexNames(
  modules: readonly ModuleManifest[],
  moduleEvents: ReadonlyMap<string, Readonly<Record<string, EventDef>>>,
): NamesIndex {
  const unnamed = modules.flatMap(routeNameProblems);
  if (unnamed.length > 0) throw new Error(unnamed.join('\n'));
  const table = owners('Table', 'A table has one owner: rename one.');
  const path = owners('Route', 'Change one of the paths.');
  const event = owners('Event', "Rename one (start it with its package's key).");
  const job = owners('Job', "Rename one (start it with its package's key).");
  const actions = new Map<string, FoundRoute>();
  const routes = new Map<RouteDef, FoundRoute>();
  const intakeRoutes = new Map<string, FoundRoute>();
  const jobs = new Map<string, JobDef>();
  const events = new Map<string, EventDef>();
  const jobOwner = new Map<string, string>();
  for (const m of modules) {
    for (const entity of m.entities ?? []) table(tableOf(entity), m.key);
    for (const bound of m.routes ?? []) {
      path(pathOf(bound.route), m.key);
      const key = `${m.key}.${bound.route.name}`;
      const found: FoundRoute = { module: m.key, key, ...bound };
      routes.set(bound.route, found);
      if (bound.route.intake) intakeRoutes.set(`${bound.route.method} ${bound.route.path}`, found);
      actions.set(key, found);
    }
    for (const def of m.jobs ?? []) {
      job(def.name, m.key);
      jobs.set(def.name, def);
      jobOwner.set(def.name, m.key);
    }
    for (const [name, def] of Object.entries(moduleEvents.get(m.key) ?? {})) {
      event(name, m.key);
      checkEvent(name, def, m.key);
      events.set(name, def);
    }
  }
  for (const def of jobs.values()) checkJob(def, jobOwner.get(def.name) ?? '', events);
  const subscribers = subscribersOf(jobs.values());
  return { actions, routes, intakeRoutes, jobs, events, subscribers, jobOwners: jobOwner };
}
