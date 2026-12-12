// A menu shows a record at its live path, worked out when a page renders; but a kept page keeps the
// path it rendered with, and a record's own clear (`recordTags`: its translation group and its kind
// in its language) doesn't reach pages of other records whose menus link to it. So when a record
// goes live for the first time or at a new path, or is taken down, rolled back or deleted (a
// publish in place changes no menu: labels are the menu's own), and a menu links to it or to a
// translation of it, every kept page is cleared. These run as subscribers of contract 5's events,
// after the change commits. A deletion clears them whenever any menu links any record, since the
// deleted record can no longer say which group it was in.
import { findItem, findItems } from '@buffcore/modules/content';
import type { EventDelivery } from '@buffcore/modules/events';
import type { Ctx, JobDef } from '@buffcore/server';
import { clearAllPages } from '../cache/purge.ts';
import { siteLocales } from '../render/locales.ts';
import { linkedIds } from './resolve.ts';
import { menusIn } from './store.ts';

/** Whether a menu links to the changed record's translation group (any link, for a deletion). */
async function linksTo(ctx: Ctx, event: EventDelivery): Promise<boolean> {
  if (event.name === 'content_published' && !event.props.first && !event.props.moved) return false;
  const menus = await menusIn(ctx, siteLocales(ctx.app).all);
  const ids = [...new Set(menus.flatMap((m) => linkedIds(m.navigation)))];
  const changed = event.subject?.id;
  if (!ids.length || !changed) return false;
  if (event.name === 'content_deleted' || ids.includes(changed)) return true;
  const item = await findItem(ctx.em, { id: changed });
  if (!item) return true;
  const root = item.sourceItemId ?? item.id;
  const linked = await findItems(ctx.em, { id: { $in: ids } });
  return linked.some((l) => (l.sourceItemId ?? l.id) === root);
}

const EVENTS = [
  'content_published',
  'content_unpublished',
  'content_rolled_back',
  'content_deleted',
];

/** One subscriber per event: clears every kept page when a menu links the changed record. */
export const navJobs: JobDef[] = EVENTS.map((on) => ({
  name: `publish.menus_on_${on.replace('content_', '')}`,
  on,
  run: async (payload, ctx) => {
    if (await linksTo(ctx, payload as EventDelivery)) await clearAllPages(ctx.app);
  },
}));
