// The navigation editor's links while a person edits them: a flat list, each with a local ID for
// the screen. Every change returns a new list; nothing here reads or saves.
import type { Navigation } from '@buffcore/contracts/content';

export interface EditLink {
  id: string;
  label: string;
  itemId?: string;
  href?: string;
}

/** A new link: to a record or to a path or address. */
export type NewLink = Omit<EditLink, 'id'>;

let next = 0;
const localId = () => `link-${++next}`;

/** A saved menu's links, ready to edit. */
export const fromMenu = (menu: Navigation | undefined): EditLink[] =>
  (menu?.links ?? []).map((l) => ({ ...saved(l), id: localId() }));

const saved = (l: NewLink): NewLink => ({
  label: l.label,
  ...(l.itemId ? { itemId: l.itemId } : {}),
  ...(l.href ? { href: l.href } : {}),
});

/** The links as `update_navigation` takes them, keeping the banner of `menu` (if any). */
export const toMenu = (links: readonly EditLink[], menu?: Navigation): Navigation => ({
  ...(menu?.banner ? { banner: menu.banner } : {}),
  links: links.map(saved),
});

/** Swap link `id` with its neighbour: `-1` up, `1` down. */
export function move(links: EditLink[], id: string, by: -1 | 1): EditLink[] {
  const at = links.findIndex((l) => l.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= links.length) return links;
  const out = [...links];
  [out[at], out[to]] = [out[to] as EditLink, out[at] as EditLink];
  return out;
}

export const rename = (links: EditLink[], id: string, label: string) =>
  links.map((l) => (l.id === id ? { ...l, label } : l));

export const remove = (links: EditLink[], id: string) => links.filter((l) => l.id !== id);

export const add = (links: EditLink[], link: NewLink): EditLink[] => [
  ...links,
  { ...saved(link), id: localId() },
];
