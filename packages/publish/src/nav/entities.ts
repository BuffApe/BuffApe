import type { Navigation } from '@buffcore/contracts/content';
import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * A menu (`top`, `footer`…) in one language, as an editor saved it (`update_navigation`): its
 * links, where each points at a record by ID (resolved to its live path when a page renders) or at
 * a path or `https` URL. A language without its own row shows the default language's. `revision`
 * is 128 random bits replaced on every save: a save names the one it read, so a later save never
 * goes over another unseen.
 */
export const MenuEntity = defineEntity({
  name: 'PublishMenu',
  tableName: 'publish_menus',
  uniques: [{ properties: ['key', 'locale'] }],
  properties: {
    id: primaryId(),
    key: p.text(),
    locale: p.text(),
    navigation: p.json<Navigation>(),
    revision: p.text(),
    updatedAt: p.datetime(),
  },
});

export const navEntities = [MenuEntity];
