import { defineEntity, type InferEntity, p, primaryId } from '@buffcore/db';

/** One table: an account's tasks. camelCase properties become snake_case columns. */
export const TaskEntity = defineEntity({
  name: 'Task',
  tableName: 'tasks',
  properties: {
    id: primaryId(),
    // Another module's row is a plain uuid column, never a relation.
    accountId: p.uuid().index(),
    title: p.text(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});

/** A row as the contract's `Task` (`InferEntity` is a row's type). */
export const toTask = (task: InferEntity<typeof TaskEntity>) => ({
  id: task.id,
  title: task.title,
  createdAt: task.createdAt.toISOString(),
});
