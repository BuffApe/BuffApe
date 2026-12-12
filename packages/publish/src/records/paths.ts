import { type EntityManager, uuidv7 } from '@buffcore/db';
import { countItems } from '@buffcore/modules/content';
import { PathEntity, RedirectEntity } from './entities.ts';
import { pathTaken } from './errors.ts';

/**
 * Paths are unique per language across every record kind, among records with a live version or
 * a draft (contract 2). A record holds its live path and its draft's; each write calls `holdPaths`
 * in its transaction with what it holds now, so a moved draft frees the path it left.
 */

/**
 * Make the item hold exactly `paths` in `locale`: release the others, take the new ones, and
 * refuse with `path_taken` when another record holds one. A draft's path doesn't end a redirect
 * there: the redirect answers until a live version takes the path (`endRedirect`, at publish).
 */
export async function holdPaths(
  em: EntityManager,
  itemId: string,
  locale: string,
  paths: readonly string[],
): Promise<void> {
  const wanted = [...new Set(paths)];
  await em.nativeDelete(PathEntity, {
    itemId,
    ...(wanted.length ? { path: { $nin: wanted } } : {}),
  });
  for (const path of wanted) {
    const [taken] = await em.execute<{ item_id: string }[]>(
      `insert into publish_paths (id, locale, path, item_id) values (?, ?, ?, ?)
       on conflict (locale, path) do update set locale = excluded.locale
       returning item_id`,
      [uuidv7(), locale, path, itemId],
    );
    if (taken?.item_id !== itemId) throw pathTaken(path);
  }
}

/** Leave a permanent redirect at the path a publish moved the item away from. */
export async function leaveRedirect(
  em: EntityManager,
  itemId: string,
  locale: string,
  fromPath: string,
): Promise<void> {
  await em.execute(
    `insert into publish_redirects (id, locale, from_path, item_id, created_at) values (?, ?, ?, ?, now())
     on conflict (locale, from_path) do update
       set item_id = excluded.item_id, to_path = null, created_at = now()`,
    [uuidv7(), locale, fromPath, itemId],
  );
}

/** End the redirect at a path a live version now takes. */
export async function endRedirect(em: EntityManager, locale: string, path: string): Promise<void> {
  await em.nativeDelete(RedirectEntity, { locale, fromPath: path });
}

/** Where a redirect at this path leads: the item it points at, or null. */
export async function redirectAt(
  em: EntityManager,
  locale: string,
  path: string,
): Promise<string | null> {
  const row = await em.findOne(RedirectEntity, { locale, fromPath: path });
  return row?.itemId ?? null;
}

/**
 * Content's key for a new record, made once from its first path (`/docs/install` →
 * `docs.install`, `/` → `index`, as content's keys allow) and never changed. When a moved record
 * still carries that key, a short suffix keeps it unique.
 */
export async function keyFor(
  em: EntityManager,
  kind: string,
  locale: string,
  path: string,
): Promise<string> {
  const key = path === '/' ? 'index' : path.slice(1).replaceAll('/', '.');
  if (!(await countItems(em, { kind, key, locale }))) return key;
  return `${key}-${uuidv7().slice(-8)}`;
}
