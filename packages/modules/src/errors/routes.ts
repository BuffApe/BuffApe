import {
  getErrorGroup,
  listErrorGroups,
  reportError,
  setErrorStatus,
} from '@buffcore/contracts/errors';
import type { InferEntity } from '@buffcore/db';
import { AppError, type Ctx, handle, pageOf } from '@buffcore/server';
import { ErrorEvent, ErrorGroup } from './entities.ts';
import { captureError } from './service.ts';

type Group = InferEntity<typeof ErrorGroup>;

async function withPeople(ctx: Ctx, groups: Group[]) {
  const counts = groups.length
    ? await ctx.em.execute<{ group_id: string; people: string }[]>(
        `select group_id, count(distinct actor_id) as people from error_events
         where group_id in (${groups.map(() => '?').join(',')}) group by group_id`,
        groups.map((g) => g.id),
      )
    : [];
  return groups.map((g) => ({
    id: g.id,
    title: g.title,
    source: g.source,
    where: g.where ?? null,
    status: g.status,
    count: g.count,
    people: Number(counts.find((c) => c.group_id === g.id)?.people ?? 0),
    firstSeenAt: g.firstSeenAt.toISOString(),
    lastSeenAt: g.lastSeenAt.toISOString(),
    firstRelease: g.firstRelease ?? null,
    lastRelease: g.lastRelease ?? null,
  }));
}

export const routes = [
  handle(reportError, async ({ body }, ctx) => {
    await captureError(ctx.app, null, {
      source: body.source,
      requestId: ctx.requestId,
      ...(ctx.actor ? { actorId: ctx.actor.id } : {}),
      ...(body.where ? { where: body.where } : {}),
      ...(body.release ? { release: body.release } : {}),
      ...(body.tags ? { tags: body.tags } : {}),
      client: {
        type: body.type,
        message: body.message,
        ...(body.stack ? { stack: body.stack } : {}),
      },
    });
    return { ok: true };
  }),

  handle(listErrorGroups, async ({ query }, ctx) => {
    const [cursorAt, cursorId] = query.cursor?.split('|') ?? [];
    const after =
      cursorAt && cursorId
        ? {
            $or: [
              { lastSeenAt: { $lt: new Date(cursorAt) } },
              { lastSeenAt: new Date(cursorAt), id: { $lt: cursorId } },
            ],
          }
        : {};
    const groups = await ctx.em.find(
      ErrorGroup,
      { status: query.status, ...after },
      { orderBy: { lastSeenAt: 'desc', id: 'desc' }, limit: query.limit + 1 },
    );
    // The cursor is where the last group was last seen, then its ID: groups share a moment.
    const page = pageOf(groups, query.limit, (g) => `${g.lastSeenAt.toISOString()}|${g.id}`);
    return { items: await withPeople(ctx, page.items), nextCursor: page.nextCursor };
  }),

  handle(getErrorGroup, async ({ params }, ctx) => {
    const group = await ctx.em.findOne(ErrorGroup, { id: params.groupId });
    if (!group) throw new AppError('not_found');
    const events = await ctx.em.find(
      ErrorEvent,
      { groupId: group.id },
      { orderBy: { at: 'desc' }, limit: 20 },
    );
    const [row] = await withPeople(ctx, [group]);
    return {
      group: row as NonNullable<typeof row>,
      events: events.map((e) => ({
        id: e.id,
        at: e.at.toISOString(),
        release: e.release ?? null,
        source: e.source,
        where: e.where ?? null,
        requestId: e.requestId ?? null,
        actorId: e.actorId ?? null,
        message: e.message,
        stack: e.stack ?? null,
        tags: e.tags,
      })),
    };
  }),

  handle(setErrorStatus, async ({ params, body }, ctx) => {
    const updated = await ctx.em.nativeUpdate(
      ErrorGroup,
      { id: params.groupId },
      { status: body.status },
    );
    if (!updated) throw new AppError('not_found');
    return { ok: true };
  }),
];
