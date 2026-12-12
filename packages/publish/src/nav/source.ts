// The menus an editor saved, as a render source (`renderSources`): for a reader of a language, each
// menu saved in it, else the default language's, with record links resolved for the reader at
// render (`resolve.ts`). Publish adds it before any piece's source, so a menu a piece generates
// under the same key (docs' `docs`) wins.
import type { Ctx } from '@buffcore/server';
import type { StoredMenu } from '../admin/nav/contract.ts';
import { siteLocales } from '../render/locales.ts';
import { type Menu, type RenderSource, renderSources } from '../render/sources.ts';
import { destinations, linkedIds, menuLinks } from './resolve.ts';
import { menusIn } from './store.ts';

/** Each key's menu for a reader of `locale`: the language's own, else the default language's. */
async function shownMenus(ctx: Ctx, locale: string): Promise<StoredMenu[]> {
  const { fallback } = siteLocales(ctx.app);
  const byKey = new Map<string, StoredMenu>();
  for (const menu of await menusIn(ctx, [...new Set([locale, fallback])]))
    if (menu.locale === locale || !byKey.has(menu.key)) byKey.set(menu.key, menu);
  return [...byKey.values()];
}

export const storedMenus: Required<RenderSource>['menus'] = async (ctx, locale) => {
  const menus = await shownMenus(ctx, locale);
  const found = await destinations(
    ctx,
    locale,
    menus.flatMap((m) => linkedIds(m.navigation)),
  );
  const out: Record<string, Menu> = {};
  for (const { key, navigation } of menus) {
    const { banner } = navigation;
    out[key] = { links: menuLinks(navigation, found), ...(banner ? { banner } : {}) };
  }
  return out;
};

/** The render source publish adds for its stored menus. */
export const navSource = renderSources.add({ publish: { menus: storedMenus } });
