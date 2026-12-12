// Reading the menus for the frame (P2's answers): the `docs` menu's top-level links are the tabs,
// each with its own sidebar groups; previous and next follow the open tab's links in order. A
// menu link's `href` is resolved for the locale by the menus' source.
import { safeHref } from './html.ts';
import type { MenuLink } from './sources.ts';

/** A link the frame draws: its label and a target content may use, or none. */
export interface FrameLink {
  label: string;
  href: string | null;
  children: FrameLink[];
  /** The target's language, when it is shown in place from another (`MenuLink`). */
  locale?: string;
}

export function frameLinks(links: readonly MenuLink[] | undefined): FrameLink[] {
  return (links ?? []).map((l) => ({
    label: l.label,
    href: l.href ? safeHref(l.href) : null,
    children: frameLinks(l.children),
    ...(l.locale ? { locale: l.locale } : {}),
  }));
}

/** The links under a link, itself first when it has a target, depth first. */
function flat(link: FrameLink): FrameLink[] {
  return [...(link.href ? [link] : []), ...link.children.flatMap(flat)];
}

/** Whether a link's target is this page (paths compare without a trailing slash or query). */
export const isHere = (link: FrameLink, here: string): boolean =>
  link.href !== null && link.href.replace(/[?#].*$/, '').replace(/(.)\/$/, '$1') === here;

export interface DocsNav {
  tabs: FrameLink[];
  /** The open tab: the one whose links hold this page, else the first. */
  active: FrameLink | null;
  /** The open tab's sidebar: groups (a link with children) and loose links. */
  sidebar: FrameLink[];
  prev: FrameLink | null;
  next: FrameLink | null;
}

export function docsNav(links: FrameLink[], here: string): DocsNav {
  const active = links.find((tab) => flat(tab).some((l) => isHere(l, here))) ?? links[0] ?? null;
  const order = active ? active.children.flatMap(flat) : [];
  const at = order.findIndex((l) => isHere(l, here));
  return {
    tabs: links,
    active,
    sidebar: active?.children ?? [],
    prev: at > 0 ? (order[at - 1] as FrameLink) : null,
    next: at >= 0 ? (order[at + 1] ?? null) : null,
  };
}
