// Where Content lives, and the kinds its screens offer.
import { useAdmin } from '../../admin-context.ts';
import type { Kinds } from './labels.tsx';

/** Content › Items: `?item=<id>` opens an item, `&view=edit` its draft, `&view=compare` two versions. */
export const ITEMS_PATH = '/content/items';
/** Content › Sets: `?set=<id>` opens a set. */
export const SETS_PATH = '/content/sets';
/** Content › Runs (the `generation` feature). */
export const RUNS_PATH = '/content/runs';
/** Content › Translations: coverage per language for strings and content. */
export const TRANSLATIONS_PATH = '/content/translations';

/** The content kinds the product shows: lists and pickers offer them. */
export function useKinds(): Kinds {
  return useAdmin().contentKinds;
}
