import { onDeleteAccount, onExportAccount } from '@buffcore/modules/privacy';
import { type Ctx, defineModule } from '@buffcore/server';
import { TaskEntity, toTask } from './entity.ts';
import migrations from './migrations/index.ts';
import { routes } from './routes.ts';

/** Tasks are an account's own rows: its data export holds them. */
export async function exportTasks(ctx: Ctx, { accountId }: { accountId: string }) {
  const rows = await ctx.em.find(TaskEntity, { accountId }, { orderBy: { id: 'asc' } });
  return { json: { 'tasks/tasks.json': rows.map(toTask) } };
}

/** Deleting an account deletes its tasks, inside the deletion's transaction. */
export async function deleteTasks(ctx: Ctx, { accountId }: { accountId: string }) {
  await ctx.em.nativeDelete(TaskEntity, { accountId });
  return {};
}

/** The reference module (the ape-add-feature skill): one table, its routes, its part of privacy. */
export default defineModule({
  key: 'tasks',
  description:
    "Members keep a short list of tasks in their account; operators see every account's.",
  scope: 'app',
  entities: [TaskEntity],
  migrations,
  routes,
  contributes: [onExportAccount.add(exportTasks), onDeleteAccount.add(deleteTasks)],
});
