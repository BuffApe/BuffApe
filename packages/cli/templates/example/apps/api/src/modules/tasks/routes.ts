import { callerAccountId, forbidden, handle, pageOf } from '@buffcore/server';
import { createTask, listAllTasks, listTasks } from './contract.ts';
import { TaskEntity, toTask } from './entity.ts';

/** A page of rows after the cursor (IDs are UUIDv7, so newest first is `id` descending). */
const after = (cursor: string | undefined) => (cursor ? { id: { $lt: cursor } } : {});

export const routes = [
  handle(listTasks, async ({ query }, ctx) => {
    const accountId = callerAccountId(ctx);
    if (!accountId) return { items: [], nextCursor: null };
    const rows = await ctx.em.find(
      TaskEntity,
      { accountId, ...after(query.cursor) },
      { orderBy: { id: 'desc' }, limit: query.limit + 1 },
    );
    return pageOf(rows.map(toTask), query.limit);
  }),
  handle(createTask, async ({ body }, ctx) => {
    const accountId = callerAccountId(ctx);
    if (!accountId) throw forbidden();
    const task = ctx.em.create(TaskEntity, { accountId, title: body.title });
    await ctx.em.flush();
    return toTask(task);
  }),
  handle(listAllTasks, async ({ query }, ctx) => {
    const rows = await ctx.em.find(TaskEntity, after(query.cursor), {
      orderBy: { id: 'desc' },
      limit: query.limit + 1,
    });
    return pageOf(rows.map(toTask), query.limit);
  }),
];
