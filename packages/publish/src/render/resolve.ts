// A request's path to a page, a redirect or nothing, in contract 3's order: normalize; take the
// locale prefix; a live record at that path in that locale; a redirect a moved record left; the
// default language's record when this locale has no variant (rendered in place, at the asked
// language's path, its canonical the default one); else not found. A person's redirect (CT21)
// leads to a path on the site. Only live versions are read: there is no draft parameter. A record
// outside its window (`pageGates`) answers not found, or once ended a temporary redirect (302) to
// its gate's target, only when a shown live page is there: never a draft, never itself. Nor is it
// anyone's translation or a move's target meanwhile: those reads take shown records only.
import { normalizePath, type RecordContent } from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import {
  findItem,
  findItems,
  findVersionOrFail,
  type ItemRow,
  type VersionRow,
} from '@buffcore/modules/content';
import type { App } from '@buffcore/server';
import { PathEntity, RedirectEntity } from '../records/entities.ts';
import { recordKinds } from '../records/kinds.ts';
import { type GateTarget, shownAt } from '../seams/gates.ts';
import { localePath, siteLocales, splitLocale } from './locales.ts';

export type Item = ItemRow;
export type Version = VersionRow;

/** A record's live version, as the renderer reads it. */
export interface Live {
  item: Item;
  version: Version;
  content: RecordContent;
}

export type Resolved =
  | { type: 'page'; live: Live; locale: string; until?: Date | null }
  | { type: 'redirect'; to: string; status: 301 | 302 }
  | { type: 'not_found'; locale: string };

/** An item's live version, when it is a record kind's and has one. */
export async function liveOf(app: App, em: EntityManager, item: Item | null): Promise<Live | null> {
  if (!item?.liveVersionId || !recordKinds.entries(app).has(item.kind)) return null;
  const version = await findVersionOrFail(em, { id: item.liveVersionId });
  return { item, version, content: version.content as RecordContent };
}

/** The live record at a path in a locale: the path's holder, when its live version is there. */
async function liveAt(app: App, em: EntityManager, locale: string, path: string) {
  const held = await em.findOne(PathEntity, { locale, path });
  if (!held) return null;
  const live = await liveOf(app, em, await findItem(em, { id: held.itemId }));
  return live && live.item.locale === locale && live.content.path === path ? live : null;
}

/** Whether a live record is in its window now (`pageGates`). */
export const shownNow = (app: App, live: Live) =>
  shownAt(app, { kind: live.item.kind, fields: live.content.fields });

/** The live record when it is shown now, else null (a campaign page outside its dates). */
const showing = (app: App, live: Live | null) =>
  live && shownNow(app, live).state === 'shown' ? live : null;

/**
 * The record's live variant in `locale` (itself, its source, or a sibling) that is shown now, or
 * null: a translation outside its window is no translation, so the default language's page shows
 * in its place, as it would without one.
 */
export async function variantIn(app: App, em: EntityManager, item: Item, locale: string) {
  const root = item.sourceItemId ?? item.id;
  const found = await findItem(em, {
    locale,
    liveVersionId: { $ne: null },
    $or: [{ id: root }, { sourceItemId: root }],
  });
  return showing(app, await liveOf(app, em, found));
}

/** Every live variant of a record shown now, its own included (the page's other languages). */
export async function variantsOf(app: App, em: EntityManager, item: Item): Promise<Live[]> {
  const root = item.sourceItemId ?? item.id;
  const items = await findItems(em, {
    liveVersionId: { $ne: null },
    $or: [{ id: root }, { sourceItemId: root }],
  });
  const lives = await Promise.all(items.map(async (i) => showing(app, await liveOf(app, em, i))));
  return lives.filter((l): l is Live => l !== null);
}

/**
 * The live path a moved record's redirect leads to, or null when the record isn't live or isn't
 * shown now: its old path is then not found, never a 301 that names the new one.
 */
async function movedTo(app: App, em: EntityManager, itemId: string) {
  return showing(app, await liveOf(app, em, await findItem(em, { id: itemId })))?.content.path;
}

/**
 * Where a redirect at a path leads, in one hop: a moved record's live path; or a person's target,
 * or, when a record has since moved away from that target, the record's live path.
 */
async function redirectAt(app: App, em: EntityManager, locale: string, path: string) {
  const row = await em.findOne(RedirectEntity, { locale, fromPath: path });
  if (row?.itemId) return (await movedTo(app, em, row.itemId)) ?? null;
  if (!row?.toPath) return null;
  if (await liveAt(app, em, locale, row.toPath)) return row.toPath;
  const next = await em.findOne(RedirectEntity, { locale, fromPath: row.toPath });
  return (next?.itemId && (await movedTo(app, em, next.itemId))) || row.toPath;
}

/** A gate's target as a path: a record's live variant in `locales`' order, or the path given. */
async function targetPath(app: App, em: EntityManager, to: GateTarget, locales: string[]) {
  if ('path' in to) return to.path;
  const item = await findItem(em, { id: to.itemId });
  for (const locale of item ? locales : []) {
    const there = await variantIn(app, em, item as Item, locale);
    if (there) return there.content.path;
  }
  return null;
}

/**
 * Where a gate's target leads a reader of `locale`, resolved as a request for it would be (a
 * variant's 301 followed once, the default language's page in place), when that is a shown page
 * other than `from`'s; else null. Its own gates aren't followed on: an ended target is no target.
 */
async function gateTarget(app: App, em: EntityManager, from: Live, locale: string, to: GateTarget) {
  const { fallback } = siteLocales(app);
  const path = await targetPath(app, em, to, [...new Set([locale, from.item.locale, fallback])]);
  if (!path) return null;
  let target = localePath(app, locale, path);
  let found = await resolveIn(app, em, target, false);
  if (found.type === 'redirect' && found.status === 301) {
    target = found.to;
    found = await resolveIn(app, em, target, false);
  }
  return found.type === 'page' && found.live.item.id !== from.item.id ? target : null;
}

/**
 * A live record's answer at `locale`: its page (with when its window ends), or outside its window
 * not found, or a 302 to its gate's target when `follow`.
 */
async function gated(
  app: App,
  em: EntityManager,
  live: Live,
  locale: string,
  follow: boolean,
): Promise<Resolved> {
  const shown = shownNow(app, live);
  if (shown.state === 'shown') return { type: 'page', live, locale, until: shown.until };
  const after = follow && shown.state === 'ended' ? shown.after : null;
  const to = after && (await gateTarget(app, em, live, locale, after));
  return to ? { type: 'redirect', to, status: 302 } : { type: 'not_found', locale };
}

export async function resolvePath(
  app: App,
  em: EntityManager,
  request: { path: string; canonical: boolean },
): Promise<Resolved> {
  const normal = normalizePath(request.path);
  if (normal !== request.path || !request.canonical) {
    return { type: 'redirect', to: normal, status: 301 };
  }
  return resolveIn(app, em, normal, true);
}

/** A normal path's answer; `follow` leads an ended record on to its gate's target. */
async function resolveIn(app: App, em: EntityManager, normal: string, follow: boolean) {
  const { locale, path } = splitLocale(app, normal);
  const { fallback } = siteLocales(app);

  const live = await liveAt(app, em, locale, path);
  if (live) return gated(app, em, live, locale, follow);

  const target = await redirectAt(app, em, locale, path);
  if (target)
    return { type: 'redirect', to: localePath(app, locale, target), status: 301 } as const;

  if (locale !== fallback) {
    const original = await liveAt(app, em, fallback, path);
    if (original) {
      const variant = await variantIn(app, em, original.item, locale);
      if (variant) {
        const to = localePath(app, locale, variant.content.path);
        return { type: 'redirect', to, status: 301 } as const;
      }
      // No version in this language: the default language's renders here, saying so.
      return gated(app, em, original, locale, follow);
    }
  }
  return { type: 'not_found', locale } as const;
}
