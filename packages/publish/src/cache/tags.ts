// What a kept page carries, so a change clears exactly the pages it touches (contract 3): every
// page `all`; its path in the reader's language; the record's translation group (the record, its
// variants, and pages rendering it in place for a language it lacks, since each lists the others
// as alternates); its kind in the reader's language (the docs menu on each doc page lists the
// others). The not-found page is never kept.
import type { RenderInput } from '@buffcore/contracts/content';

/** Every kept page: a navigation change clears them all. */
export const ALL_PAGES = 'all';

export const pathTag = (locale: string, path: string) => `path:${locale}:${path}`;
export const kindTag = (locale: string, kind: string) => `kind:${locale}:${kind}`;
/** A record and its translations share their source's ID (`sourceItemId`, else their own). */
export const groupTag = (root: string) => `group:${root}`;

/**
 * The tags a rendered page adds to the path's own (`ALL_PAGES`, `pathTag`, set by the cache). A
 * docs page in another language also carries its kind in the default language (`fallback`): its
 * sidebar lists the default language's docs it lacks, so their publish clears it at once.
 */
export function pageTags(input: RenderInput, root: string | null, fallback?: string): string[] {
  if (!input.record) return [];
  const kind = input.record.kind;
  const listed =
    input.layout === 'docs' && fallback && fallback !== input.locale
      ? [kindTag(fallback, kind)]
      : [];
  return [kindTag(input.locale, kind), ...listed, ...(root ? [groupTag(root)] : [])];
}

/** A record that changed: its item, its source (for translations), its kind and language. */
export interface ChangedRecord {
  id: string;
  sourceItemId?: string | null;
  kind: string;
  locale: string;
}

/**
 * What a record's publish, unpublish, roll back or delete clears: its translation group (wherever
 * it was or is, so a moved record's old path goes too) and the pages of its kind in its language
 * (menus listing it).
 */
export const recordTags = (record: ChangedRecord): string[] => [
  groupTag(record.sourceItemId ?? record.id),
  kindTag(record.locale, record.kind),
];
