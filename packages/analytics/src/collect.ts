// The collector (contract 3): takes a batch as a sender posts it, keeps what the list allows
// (`checkBatch`), records each `install_merged` as a merge, and writes one row per kept event.
// A body whose envelope is malformed, or whose install ID was forgotten, keeps nothing; it is
// never an error.
import { checkBatch, validValue } from './check.ts';
import type { UsageEvent } from './events.ts';
import { asInstall } from './identity.ts';
import { EVENTS_TABLE, FORGOTTEN_TABLE, MERGES_TABLE, run, type Store } from './store.ts';

/** Contract 3's answer. */
export interface Collected {
  accepted: number;
  dropped: number;
}

interface Envelope {
  install: string;
  session: string;
  project: string | null;
  version: string;
}

const ID = { kind: 'install' } as const;

/** The batch's envelope, or null when any of it is malformed. */
function envelope(body: Record<string, unknown>): Envelope | null {
  const install = asInstall(body.install);
  const project = body.project ?? null;
  if (!install || !validValue(ID, body.session)) return null;
  if (project !== null && !validValue(ID, project)) return null;
  if (!validValue({ kind: 'version' }, body.version)) return null;
  return {
    install: install.id,
    session: body.session as string,
    project: project as string | null,
    version: body.version as string,
  };
}

/** Records that `from` is now the same person as `to`, and moves any merge that pointed at `from`. */
export async function merge(store: Store, from: string, to: string, at: string): Promise<void> {
  const [found] = await run(store, `select to_id from ${MERGES_TABLE} where from_id = ?`, [to]);
  const target = (found?.to_id as string | undefined) ?? to;
  if (target === from) return;
  await run(store, `update ${MERGES_TABLE} set to_id = ? where to_id = ?`, [target, from]);
  await run(
    store,
    `insert into ${MERGES_TABLE} (from_id, to_id, at) values (?, ?, ?)
     on conflict (from_id) do update set to_id = excluded.to_id, at = excluded.at`,
    [from, target, at],
  );
}

const iso = (at: string) => new Date(at).toISOString();

/** Checks a batch and writes what it keeps. `now` is the time it was received. */
export async function collect(store: Store, body: unknown, now = new Date()): Promise<Collected> {
  const given = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const all = Array.isArray(given.events) ? given.events.length : 0;
  const head = envelope(given);
  if (!head) return { accepted: 0, dropped: all };
  // A batch under a forgotten ID was on its way when the person forgot it: drop it whole.
  const forgotten = await run(store, `select 1 from ${FORGOTTEN_TABLE} where id = ?`, [
    head.install,
  ]);
  if (forgotten.length) return { accepted: 0, dropped: all };
  const { events, accepted, dropped } = checkBatch(given.events);
  if (!events.length) return { accepted, dropped };
  const received = now.toISOString();
  const row = (e: UsageEvent) => [
    ...[head.install, head.session, head.project, head.version],
    ...[e.name, iso(e.at), JSON.stringify(e.props), received],
  ];
  await run(
    store,
    `insert into ${EVENTS_TABLE} (install, session, project, version, name, at, props, received)
     values ${events.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
    events.flatMap(row),
  );
  for (const e of events)
    if (e.name === 'install_merged' && e.props.from !== head.install)
      await merge(store, e.props.from, head.install, iso(e.at));
  return { accepted, dropped };
}
