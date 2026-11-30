import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onExportAccount,
} from '@buffcore/modules/privacy';
import type { Ctx } from '@buffcore/server';
import { ItemEntity } from './entity.ts';

export async function exportItems(ctx: Ctx, { accountId }: AccountPeople) {
  const rows = await ctx.em.find(ItemEntity, { accountId }, { orderBy: { id: 'asc' } });
  return { json: { '{{key}}/items.json': rows.map(({ id, title }) => ({ id, title })) } };
}

export async function deleteItems(ctx: Ctx, { accountId }: AccountDeletion) {
  await ctx.em.nativeDelete(ItemEntity, { accountId });
  return {};
}

export const privacy = [onExportAccount.add(exportItems), onDeleteAccount.add(deleteItems)];
