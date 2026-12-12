import { AppError, type Ctx } from '@buffcore/server';
import { ContentItem, ContentVersion } from './entities.ts';
import { contentKind } from './kinds.ts';

/**
 * A kind another package writes through its own actions (a record kind keeps its paths beside
 * the item): content's generic doors refuse it, naming the action to use instead. The package's
 * own functions still call content's (`createItem`, `saveDraft`, sets), which don't check this.
 */
export const GENERIC_DOORS = ['create', 'update', 'publish', 'rollBack'] as const;
export type GenericDoor = (typeof GENERIC_DOORS)[number];

const refused = (action: string) =>
  new AppError(
    { code: 'kind_guarded', status: 409, messageKey: 'content.errors.kindGuarded' },
    { action },
  );

/** Refuse a guarded kind at a generic door. */
export function guardKind(ctx: Ctx, kind: string, door: GenericDoor): void {
  const action = contentKind(ctx.app, kind)?.writtenBy?.[door];
  if (action) throw refused(action);
}

/** Refuse an item of a guarded kind; an unknown item is left to the action's own answer. */
export async function guardItem(ctx: Ctx, itemId: string, door: GenericDoor): Promise<void> {
  const item = await ctx.em.findOne(ContentItem, { id: itemId }, { fields: ['kind'] });
  if (item) guardKind(ctx, item.kind, door);
}

/** Refuse a version whose item is of a guarded kind. */
export async function guardVersion(ctx: Ctx, versionId: string, door: GenericDoor): Promise<void> {
  const version = await ctx.em.findOne(ContentVersion, { id: versionId }, { fields: ['itemId'] });
  if (version) await guardItem(ctx, version.itemId, door);
}

/** Refuse a set holding any version of a guarded kind. */
export async function guardSet(ctx: Ctx, setId: string, door: GenericDoor): Promise<void> {
  const kinds = await ctx.em.execute<{ kind: string }[]>(
    `select distinct i.kind from content_versions v join content_items i on i.id = v.item_id
     where v.set_id = ?`,
    [setId],
  );
  for (const { kind } of kinds) guardKind(ctx, kind, door);
}
