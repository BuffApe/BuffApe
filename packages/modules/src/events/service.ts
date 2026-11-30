import { uuidv7 } from '@buffcore/db';
import { type App, type Ctx, type EventDef, type EventPropType, enqueue } from '@buffcore/server';
import { Event } from './entities.ts';

type Props = Record<string, string | number | boolean>;

/** What an event is about: a package's noun (`note`, `profile`) and its ID. */
export interface Subject {
  type: string;
  id: string;
}

/** A subscriber's payload (a job with `on`): the event, as it was recorded. */
export interface EventDelivery {
  id: string;
  name: string;
  /** When it happened, ISO 8601. */
  at: string;
  subject: Subject | null;
  props: Props;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every event declared by a module that is on, with its subject and props (indexed at start). */
export const declaredEvents = (app: App): ReadonlyMap<string, EventDef> => app.composition.events;

/** Props must be declared and typed: IDs, numbers, booleans or one of an enum's values. */
export function validProps(
  spec: Readonly<Record<string, EventPropType>> = {},
  props: Props = {},
): boolean {
  return Object.entries(props).every(([key, value]) => {
    const type = spec[key];
    if (type === undefined) return false;
    if (type === 'id') return typeof value === 'string' && UUID.test(value);
    if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
    if (type === 'boolean') return typeof value === 'boolean';
    return typeof value === 'string' && type.includes(value);
  });
}

export interface EventRow {
  id: string;
  name: string;
  at: Date;
  props: Props;
  subject?: Subject | undefined;
  accountId?: string | undefined;
  sessionId?: string | undefined;
  /** The apps' own events: their random device ID, kept in props as `deviceId`. */
  deviceId?: string | undefined;
  surface: string;
  appVersion: string;
  platform: string;
  locale: string;
}

/** Declared, with valid props, and about a subject of the declared type (when it names one). */
const fits = (def: EventDef | undefined, row: EventRow) =>
  def !== undefined &&
  validProps(def.props, row.props) &&
  (!row.subject || !def.subject || row.subject.type === def.subject);

const propsOf = (r: EventRow): Props =>
  r.deviceId ? { ...r.props, deviceId: r.deviceId } : r.props;

/** Queue one delivery per subscriber of each event, through the caller's transaction. */
async function deliver(ctx: Ctx, rows: EventRow[]): Promise<void> {
  for (const r of rows) {
    for (const job of ctx.app.composition.subscribers.get(r.name) ?? []) {
      const delivery: EventDelivery = {
        id: r.id,
        name: r.name,
        at: r.at.toISOString(),
        subject: r.subject ?? null,
        props: propsOf(r),
      };
      await enqueue(ctx, job.name, delivery, { key: r.id });
    }
  }
}

/**
 * Check against the declarations and batch-insert through `ctx.em`, with one delivery queued per
 * subscriber of each new event in the same transaction, so both commit with the caller's write
 * or neither does. Duplicates (a client's retries) are ignored.
 */
export async function insertEvents(
  ctx: Ctx,
  rows: EventRow[],
): Promise<{ accepted: number; rejected: number }> {
  const declared = declaredEvents(ctx.app);
  const actor = ctx.actor ?? { kind: 'system' as const, id: 'anonymous' };
  const flowAccount = ctx.flow && actor.kind === 'system' ? actor.accountId : undefined;
  const good = rows.filter((r) => fits(declared.get(r.name), r));
  if (good.length > 0) {
    const receivedAt = new Date();
    await ctx.em.transactional(async (em) => {
      const inserted = await em
        .getKysely<{ events: Record<string, unknown> }>()
        .insertInto('events')
        .values(
          good.map((r) => ({
            id: r.id,
            name: r.name,
            at: r.at,
            received_at: receivedAt,
            actor_kind: actor.kind,
            actor_id: actor.id,
            account_id:
              flowAccount ??
              r.accountId ??
              actor.actingAccountId ??
              (actor.accountIds?.length === 1 ? actor.accountIds[0] : null),
            subject_type: r.subject?.type ?? null,
            subject_id: r.subject?.id ?? null,
            session_id: r.sessionId ?? null,
            surface: r.surface,
            app_version: r.appVersion,
            platform: r.platform,
            locale: r.locale,
            props: JSON.stringify(propsOf(r)),
          })),
        )
        .onConflict((oc) => oc.column('id').doNothing())
        .returning('id')
        .execute();
      const fresh = new Set(inserted.map((row) => String(row.id)));
      await deliver(
        { ...ctx, em },
        good.filter((r) => fresh.has(r.id)),
      );
    });
  }
  const rejected = rows.length - good.length;
  if (rejected > 0) ctx.log.warn({ events: { rejected } }, 'events rejected');
  return { accepted: good.length, rejected };
}

/**
 * Record one event on the server, about `subject`, as the acting person, in the request's
 * language. It is written through `ctx.em`: inside a transaction, it commits with the write that
 * caused it, and its subscribers' deliveries with it.
 */
export async function emit(
  ctx: Ctx,
  name: string,
  event: { subject?: Subject; props?: Props } = {},
): Promise<void> {
  const result = await insertEvents(ctx, [
    {
      id: uuidv7(),
      name,
      at: new Date(),
      props: event.props ?? {},
      subject: event.subject,
      surface: 'api',
      appVersion: ctx.app.env.APE_RELEASE,
      platform: 'api',
      locale: ctx.locale,
    },
  ]);
  if (result.rejected)
    throw new Error(
      `Event "${name}" is not declared, or its subject or props don't match the declaration`,
    );
}

export { Event };
