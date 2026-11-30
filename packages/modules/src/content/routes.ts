import {
  addContentVariant,
  addToContentSet,
  createContentItem,
  createContentSet,
  createPreviewToken,
  getContentItem,
  getContentSet,
  getContentVersion,
  listContentDrafts,
  listContentItems,
  listContentSets,
  publishContentSet,
  readContent,
  removeFromContentSet,
  rollBackContentSet,
  saveContentDraft,
  sendBackContentSet,
  submitContentSet,
} from '@buffcore/contracts/content';
import { handle, notFound } from '@buffcore/server';
import { listFreeDrafts } from './drafts.ts';
import * as items from './items.ts';
import * as preview from './preview.ts';
import { publishSet, rollBackSet } from './publish.ts';
import { getPublished } from './read.ts';
import * as sets from './sets.ts';
import { addVariant } from './variants.ts';

export const routes = [
  handle(readContent, async ({ params }, ctx) => {
    const read = await getPublished(ctx, params.kind, params.key);
    if (!read) throw notFound();
    return read;
  }),
  handle(createPreviewToken, ({ body }, ctx) => preview.createPreviewToken(ctx, body)),
  handle(addContentVariant, ({ params, body }, ctx) => addVariant(ctx, params.itemId, body.locale)),

  handle(listContentItems, ({ query }, ctx) => items.listItems(ctx, query)),
  handle(getContentItem, ({ params }, ctx) => items.getItem(ctx, params.itemId)),
  handle(getContentVersion, ({ params }, ctx) =>
    items.getVersion(ctx, params.itemId, params.versionId),
  ),
  handle(createContentItem, ({ body }, ctx) => items.createItem(ctx, body)),
  handle(saveContentDraft, ({ params, body }, ctx) =>
    items.saveDraft(ctx, params.itemId, body.content),
  ),

  handle(listContentDrafts, ({ query }, ctx) => listFreeDrafts(ctx, query)),
  handle(listContentSets, ({ query }, ctx) => sets.listSets(ctx, query)),
  handle(createContentSet, ({ body }, ctx) => sets.createSet(ctx, body)),
  handle(getContentSet, ({ params }, ctx) => sets.getSet(ctx, params.setId)),
  handle(addToContentSet, async ({ params, body }, ctx) => {
    await sets.addVersion(ctx, params.setId, body.versionId);
    return { ok: true };
  }),
  handle(removeFromContentSet, async ({ params }, ctx) => {
    await sets.removeVersion(ctx, params.setId, params.versionId);
    return { ok: true };
  }),
  handle(submitContentSet, ({ params }, ctx) => sets.submitSet(ctx, params.setId)),
  handle(sendBackContentSet, ({ params, body }, ctx) =>
    sets.sendBack(ctx, params.setId, body.note),
  ),
  handle(publishContentSet, ({ params }, ctx) => publishSet(ctx, params.setId)),
  handle(rollBackContentSet, ({ params }, ctx) => rollBackSet(ctx, params.setId)),
];
