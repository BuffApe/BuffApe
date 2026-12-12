// The `docs` menu, built from the live docs of one language (P2): tabs, each with its sidebar of
// groups, in order. Pure: the rows come from one query (`source.ts`).
//
// - **Tabs** come from paths, with no setup: a section is a first path segment under `/docs` that
//   has docs below it (`/docs/api/…`), and its tab is labelled by the doc at `/docs/api`, else by the
//   segment. Every other doc, the docs home (`/docs`) among them, is in the home tab, labelled by
//   the home doc's title, else "Docs". The home tab comes first; sections follow their first doc.
// - **Groups** are the docs' `group`; docs sort by `order` (lowest first, none last), then title,
//   and a group sits where its first doc does. A doc with no group is a loose link in that place.
import type { MenuLink } from '@buffcore/publish';
import { DOCS_PREFIX } from '../kind/index.ts';

/** One live doc as the menu needs it: its path in its language, title and sidebar fields. */
export interface NavDoc {
  id: string;
  /** The doc this one translates, or null for an original. */
  sourceItemId: string | null;
  locale: string;
  path: string;
  title: string;
  group: string | null;
  /** The language the group's name is in, when it isn't the doc's (a translated name). */
  groupLocale?: string;
  order: number | null;
}

/** A doc and its translations share one root: its source's ID, else its own (as publish's). */
const rootOf = (doc: NavDoc) => doc.sourceItemId ?? doc.id;

/**
 * The docs a reader of `locale` sees: theirs, and the default language's ones they lack. Docs
 * sharing a root are one doc, whichever language is the original (a Spanish original's English
 * translation is not shown again in Spanish). A doc they lack sits in its group's name in their
 * language, as its translated group mates call it ("Get started" is "Empezar" when a translated
 * doc of "Get started" says so), else its own, marked as in its language.
 */
export function docsFor(docs: readonly NavDoc[], locale: string, fallback: string): NavDoc[] {
  const own = docs.filter((d) => d.locale === locale);
  if (locale === fallback) return own;
  const translations = new Map(own.map((d) => [rootOf(d), d]));
  const paths = new Set(own.map((d) => d.path));
  const originals = docs.filter((d) => d.locale === fallback);
  const groups = new Map<string, string>();
  for (const doc of originals) {
    const group = translations.get(rootOf(doc))?.group;
    if (doc.group && group && !groups.has(doc.group)) groups.set(doc.group, group);
  }
  const missing = originals
    .filter((d) => !translations.has(rootOf(d)) && !paths.has(d.path))
    .map((d) => {
      if (!d.group) return d;
      const named = groups.get(d.group);
      return named ? { ...d, group: named, groupLocale: locale } : d;
    });
  return [...own, ...missing];
}

/** Docs in their place: by `order` (none last), then title in the reader's language, then path. */
export const byPlace = (locale: string) => (a: NavDoc, b: NavDoc) =>
  (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) ||
  a.title.localeCompare(b.title, locale) ||
  a.path.localeCompare(b.path);

/** The section a path opens or sits in (`/docs/api/keys` → `api`), or null. */
function segmentOf(path: string): string | null {
  if (!path.startsWith(`${DOCS_PREFIX}/`)) return null;
  return path.slice(DOCS_PREFIX.length + 1).split('/')[0] as string;
}

export interface MenuOptions {
  /** The reader's language: a link to a doc in another is marked with its own. */
  locale: string;
  /** A record's path as the reader asks for it (`localePath`). */
  href: (doc: NavDoc) => string;
  /** The home tab's label when there is no docs home ("Docs"). */
  homeLabel: string;
}

function link(doc: NavDoc, options: MenuOptions): MenuLink {
  return {
    label: doc.title,
    href: options.href(doc),
    ...(doc.locale === options.locale ? {} : { locale: doc.locale }),
  };
}

/** A tab's sidebar: groups where their first doc sits, loose docs in place. */
function sidebar(docs: readonly NavDoc[], options: MenuOptions): MenuLink[] {
  const out: MenuLink[] = [];
  const groups = new Map<string, MenuLink[]>();
  for (const doc of docs) {
    if (!doc.group) {
      out.push(link(doc, options));
      continue;
    }
    let children = groups.get(doc.group);
    if (!children) {
      children = [];
      groups.set(doc.group, children);
      const named = doc.groupLocale ?? doc.locale;
      out.push({
        label: doc.group,
        children,
        ...(named === options.locale ? {} : { locale: named }),
      });
    }
    children.push(link(doc, options));
  }
  return out;
}

interface Tab {
  docs: NavDoc[];
  index: NavDoc | undefined;
  label: string;
}

/** The `docs` menu's links: one per tab, each holding its sidebar. Empty with no docs. */
export function docsMenu(docs: readonly NavDoc[], options: MenuOptions): MenuLink[] {
  const sorted = [...docs].sort(byPlace(options.locale));
  const sections = new Set(
    sorted.flatMap((d) => {
      const segment = segmentOf(d.path);
      return segment && d.path !== `${DOCS_PREFIX}/${segment}` ? [segment] : [];
    }),
  );
  const home: Tab = {
    docs: [],
    index: sorted.find((d) => d.path === DOCS_PREFIX),
    label: options.homeLabel,
  };
  const tabs = new Map<string, Tab>();
  for (const doc of sorted) {
    const segment = segmentOf(doc.path);
    if (!segment || !sections.has(segment)) {
      home.docs.push(doc);
      continue;
    }
    let tab = tabs.get(segment);
    if (!tab) {
      const index = sorted.find((d) => d.path === `${DOCS_PREFIX}/${segment}`);
      tab = { docs: [], index, label: segment };
      tabs.set(segment, tab);
    }
    tab.docs.push(doc);
  }
  const shown = [...(home.docs.length ? [home] : []), ...tabs.values()];
  return shown.map((tab) => {
    const first = tab.index ?? (tab.docs[0] as NavDoc);
    return {
      label: tab.index?.title ?? tab.label,
      href: options.href(first),
      children: sidebar(tab.docs, options),
      ...(tab.index && tab.index.locale !== options.locale ? { locale: tab.index.locale } : {}),
    };
  });
}
