// What the "/" block picker lists (P1: text, then each piece's blocks, then media), and the block a
// pick inserts. Plain functions; the picker's view draws them.
import type { BlockDefinitions, SavedBlock } from '@buffcore/contracts/content';

export interface PickerItem {
  type: string;
  label: string;
}

/** `text` and `media` for the core blocks; a piece's blocks under its key (`docs.callout`: `docs`). */
export const groupOf = (type: string): string =>
  type === 'image' ? 'media' : type.includes('.') ? (type.split('.')[0] as string) : 'text';

const ORDER = (group: string) => (group === 'text' ? 0 : group === 'media' ? 2 : 1);

/**
 * The picker's groups in P1's order, each block named by its `labelKey` (`label` turns it into
 * words), filtered by what was typed after "/" and by the kind's allowed blocks, if it sets them.
 */
export function pickerGroups(
  defs: BlockDefinitions,
  options: { label: (key: string) => string; query?: string; allowed?: readonly string[] },
): { group: string; items: PickerItem[] }[] {
  const query = (options.query ?? '').trim().toLocaleLowerCase();
  const groups = new Map<string, PickerItem[]>();
  for (const def of defs.values()) {
    if (options.allowed && !options.allowed.includes(def.type)) continue;
    const label = def.labelKey ? options.label(def.labelKey) : def.type;
    if (query && !`${label} ${def.type}`.toLocaleLowerCase().includes(query)) continue;
    const group = groupOf(def.type);
    groups.set(group, [...(groups.get(group) ?? []), { type: def.type, label }]);
  }
  return [...groups]
    .map(([group, items]) => ({ group, items }))
    .sort((a, b) => ORDER(a.group) - ORDER(b.group));
}

/**
 * The block a pick inserts, at its current version: empty text for a paragraph or heading, empty
 * settings for the others, which its form then fills (saving before that is refused, naming the
 * field, as P1's refused setting shows).
 */
export function newBlock(defs: BlockDefinitions, type: string): SavedBlock {
  const def = defs.get(type);
  if (!def) throw new Error(`No block "${type}" in this release`);
  const settings =
    type === 'paragraph' ? { text: '' } : type === 'heading' ? { level: 2, text: '' } : {};
  return { type, version: def.version, settings };
}
