// The menus an editor saves (`update_navigation`) and the read the console opens with. A save
// replaces one menu in one language at the revision its caller read, in one statement, so two
// saves never both win; its audit line keeps the menu as it was, to put back; it clears every kept
// page once it commits (`changingPages`), since every page's frame shows the menus.
import { randomBytes } from 'node:crypto';
import { MENU_KEYS, type MenuKey, type Navigation } from '@buffcore/contracts/content';
import { findItems } from '@buffcore/modules/content';
import type { Ctx } from '@buffcore/server';
import type { MenuTarget, StoredMenu } from '../admin/nav/contract.ts';
import { changingPages } from '../cache/purge.ts';
import { ALL_PAGES } from '../cache/tags.ts';
import { recordKinds } from '../records/kinds.ts';
import { siteLocales } from '../render/locales.ts';
import { menuLocale, menuStale, menuTarget } from './errors.ts';
import { destinations, linkedIds } from './resolve.ts';

interface Row {
  key: MenuKey;
  locale: string;
  navigation: Navigation;
  revision: string;
  updated_at: Date | string;
}

const COLUMNS = 'key, locale, navigation, revision, updated_at';

const stored = (row: Row): StoredMenu => ({
  key: row.key,
  locale: row.locale,
  revision: row.revision,
  navigation: row.navigation,
  updatedAt: new Date(row.updated_at).toISOString(),
});

/** A language the product serves, or refused. */
function served(ctx: Ctx, locale: string): string {
  if (!siteLocales(ctx.app).all.includes(locale)) throw menuLocale(locale);
  return locale;
}

/** The menus the frame draws (`MENU_KEYS`) saved in these languages, by key and language. */
export async function menusIn(ctx: Ctx, locales: readonly string[]): Promise<StoredMenu[]> {
  const rows = await ctx.em.execute<Row[]>(
    `select ${COLUMNS} from publish_menus where locale in (?) and key in (?) order by key, locale`,
    [[...locales], [...MENU_KEYS]],
  );
  return rows.map(stored);
}

/** Every record the menu links to exists and is a page (a record kind's), or refused. */
async function checkTargets(ctx: Ctx, navigation: Navigation) {
  const ids = [...new Set(linkedIds(navigation))];
  if (!ids.length) return;
  const kinds = [...recordKinds.entries(ctx.app).keys()];
  const found = new Set(
    (await findItems(ctx.em, { id: { $in: ids }, kind: { $in: kinds } })).map((i) => i.id),
  );
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) throw menuTarget(missing);
}

export interface UpdateNavigationInput {
  key: MenuKey;
  locale: string;
  revision: string | null;
  navigation: Navigation;
}

/**
 * Backs `update_navigation`: replace a menu in a language. `revision` is the one read, or null
 * when the language has no menu of its own; anything saved since is refused (`menu_stale`). The
 * audit line (`publish.update_navigation`) keeps the menu before the save, or null.
 */
export async function updateNavigation(
  ctx: Ctx,
  input: UpdateNavigationInput,
): Promise<StoredMenu> {
  const locale = served(ctx, input.locale);
  await checkTargets(ctx, input.navigation);
  const next = randomBytes(16).toString('hex');
  const json = JSON.stringify(input.navigation);
  return changingPages(ctx, async (em, changed) => {
    const [before] = await em.execute<Pick<Row, 'navigation'>[]>(
      'select navigation from publish_menus where key = ? and locale = ? for update',
      [input.key, locale],
    );
    const [row] =
      input.revision === null
        ? await em.execute<Row[]>(
            `insert into publish_menus (id, key, locale, navigation, revision, updated_at)
             values (gen_random_uuid(), ?, ?, ?::jsonb, ?, now())
             on conflict (key, locale) do nothing returning ${COLUMNS}`,
            [input.key, locale, json, next],
          )
        : await em.execute<Row[]>(
            `update publish_menus set navigation = ?::jsonb, revision = ?, updated_at = now()
             where key = ? and locale = ? and revision = ? returning ${COLUMNS}`,
            [json, next, input.key, locale, input.revision],
          );
    if (!row) throw menuStale;
    await ctx.app.hooks.call(
      'server.audit',
      { ...ctx, em },
      {
        action: 'publish.update_navigation',
        result: 'ok',
        detail: { key: input.key, locale, before: before?.navigation ?? null },
      },
    );
    changed([ALL_PAGES]);
    return stored(row);
  });
}

/**
 * The console's read: the menus saved in `locale` and in the default language, and where each
 * record link leads for a reader of `locale` (null while it has no live page there).
 */
export async function readNavigation(ctx: Ctx, asked?: string) {
  const { fallback, all } = siteLocales(ctx.app);
  const locale = served(ctx, asked ?? fallback);
  const menus = await menusIn(ctx, [...new Set([locale, fallback])]);
  const ids = [...new Set(menus.flatMap((m) => linkedIds(m.navigation)))];
  const found = await destinations(ctx, locale, ids);
  const targets: MenuTarget[] = ids.map((itemId) => {
    const to = found.get(itemId);
    return to
      ? { itemId, title: to.title, href: to.href, ...(to.locale ? { locale: to.locale } : {}) }
      : { itemId, title: null, href: null };
  });
  return { locale, fallback, locales: [...all], menus, targets };
}
