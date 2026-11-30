import { cursorQuery, page, route, zId } from '@buffcore/contracts';
import { z } from 'zod';

// The routes' schemas, shared by the server, the admin and the app (they import this file).

export const Task = z.object({ id: zId, title: z.string(), createdAt: z.iso.datetime() });
export type Task = z.infer<typeof Task>;

/** Signed in (the default): the caller's account's tasks. */
export const listTasks = route({
  method: 'GET',
  path: '/v1/tasks',
  query: cursorQuery,
  response: page(Task),
  name: 'list_tasks',
  description:
    "List the caller's account's tasks, newest first. Pass an optional cursor and limit to page through the tasks and receive a next cursor.",
  closedBecause: "A person's app session",
});

/**
 * A member's own write: a `name` but no `action`. An operator's write is a business action and
 * carries both (the ape-add-route skill).
 */
export const createTask = route({
  method: 'POST',
  path: '/v1/tasks',
  body: z.object({ title: z.string().trim().min(1).max(200) }),
  response: Task,
  name: 'create_task',
  description:
    "Pass a title to create a task in the caller's account. Returns the new task with its ID and creation time.",
  closedBecause: "A person's app session",
});

/** The console's list: operators with the `support` role (the Owner always may). */
export const listAllTasks = route({
  method: 'GET',
  path: '/v1/admin/tasks',
  query: cursorQuery,
  response: page(Task),
  roles: ['support'],
  name: 'list_all_tasks',
  description:
    "List tasks across every account for the support console, newest first. Pass an optional cursor and limit; returns tasks and a next cursor.",
  closedBecause: "An operator's console action",
});
