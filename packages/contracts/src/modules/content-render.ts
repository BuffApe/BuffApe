import { z } from 'zod';
import { zId } from '../common.ts';
import { Body } from './content-blocks.ts';
import { LAYOUTS, zPath } from './content-records.ts';

/**
 * Rendering, routes and the cache (docs/plans/content-contracts.md, contract 3). The resolver
 * turns a request's path into a page, a redirect or nothing; the renderer draws a page from
 * `RenderInput` alone, so it reads no database and caches cleanly.
 */

/**
 * The frame's places a product fills with its own parts (the seam): the page head (a tool's
 * script, behind consent), the top bar's end, before and after the body, the sidebar's foot and
 * the footer. Places are code, filled per layout; a part that loads an outside script names the
 * consent purpose it waits for.
 */
export const PLACES = [
  'head',
  'top_bar_end',
  'before_body',
  'after_body',
  'sidebar_end',
  'footer',
] as const;
export type Place = (typeof PLACES)[number];

/** A part placed in the frame: which registered part, its settings, and the consent it needs. */
export const PlacedPart = z.object({
  part: z.string(),
  settings: z.record(z.string(), z.unknown()),
  /** A consent purpose (`consent` module); the part loads only after the visitor gives it. */
  consent: z.string().nullable(),
});
export type PlacedPart = z.infer<typeof PlacedPart>;

// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Text in a menu (a label, the banner's line): no control characters. */
const navText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !CONTROL.test(text), 'No control characters.');

/**
 * A menu link's target: a path on this site (`/pricing`, never `//`), or an `http`/`https` URL with
 * a host and no user name or password. Any other scheme (`javascript:`, `data:`), whitespace, a
 * backslash or a control character is refused.
 */
export function navHref(href: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (!href || /[\u0000-\u0020\u007f-\u009f\\]/.test(href)) return false;
  if (href.startsWith('/')) return !href.startsWith('//');
  try {
    const url = new URL(href);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.host !== '' &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

const zNavHref = z
  .string()
  .max(2000)
  .refine(navHref, 'A path on this site, such as /pricing, or an http or https address.');

/** The menus the frame draws, and so the menus an editor saves. */
export const MENU_KEYS = ['top', 'footer'] as const;
export type MenuKey = (typeof MENU_KEYS)[number];

/** The most links a menu holds. */
export const MENU_MAX_LINKS = 50;

/**
 * A saved menu link: to a record (by item, so renames and moves follow) or to a path or URL,
 * exactly one. Menus are flat lists; dropdowns come later.
 */
export const NavLink = z
  .strictObject({ label: navText(80), itemId: zId.optional(), href: zNavHref.optional() })
  .refine((l) => Boolean(l.itemId) !== Boolean(l.href), 'A link points at a page or an address.');
export type NavLink = z.infer<typeof NavLink>;

/** A banner over the frame: a short line and an optional link (a path on the site or a URL). */
export const NavBanner = z.strictObject({
  text: navText(200),
  link: z.strictObject({ label: navText(80), href: zNavHref }).optional(),
});
export type NavBanner = z.infer<typeof NavBanner>;

/**
 * A saved menu (`publish_menus`, one per key and language): its links and, on `top`, the frame's
 * banner.
 */
export const Navigation = z.strictObject({
  links: z.array(NavLink).max(MENU_MAX_LINKS),
  banner: NavBanner.optional(),
});
export type Navigation = z.infer<typeof Navigation>;

/**
 * A link as the frame gets it: its `href` resolved for the reader (a record's path in their
 * language), or none for a group; a piece's generated menu (docs' `docs`) nests groups.
 */
export const FrameLink: z.ZodType<NavLinkShape> = z.lazy(() =>
  z.object({
    label: z.string(),
    itemId: zId.optional(),
    href: z.string().optional(),
    locale: z.string().optional(),
    children: z.array(FrameLink).optional(),
  }),
);
export interface NavLinkShape {
  label: string;
  itemId?: string;
  href?: string;
  /** The target's language, when it is shown in place from another. */
  locale?: string;
  children?: NavLinkShape[];
}

/** A menu as the frame gets it. */
export const FrameMenu = z.object({
  links: z.array(FrameLink),
  banner: z
    .object({
      text: z.string(),
      link: z.object({ label: z.string(), href: z.string() }).optional(),
    })
    .optional(),
});
export type FrameMenu = z.infer<typeof FrameMenu>;

/** The same page in another language, for the language menu and `hreflang`. */
export const Alternate = z.object({ locale: z.string(), path: zPath });

/**
 * Everything a renderer needs for one page. Never holds a draft unless `preview` is true. A path
 * with no page has its own input: no record, status 404, the frame in the asked language. When
 * the asked language (`locale`, from the path) has no version of the page, the default language's
 * renders in place: `record.locale` differs from `locale`, the renderer says so, and `canonical`
 * is the default language's path.
 */
export const RenderInput = z.object({
  record: z
    .object({
      itemId: zId,
      kind: z.string(),
      locale: z.string(),
      path: zPath,
      versionNo: z.number().int(),
      title: z.string(),
      summary: z.string().nullable(),
      fields: z.record(z.string(), z.unknown()),
      /** Upgraded to the running release's blocks. */
      body: Body,
      publishedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  /** The language the reader asked for, from the path's prefix; the frame speaks it. */
  locale: z.string(),
  /** 200 for a page, 404 for the not-found page. */
  status: z.union([z.literal(200), z.literal(404)]),
  layout: z.enum(LAYOUTS),
  /** The menus the layout shows, by key, with each link's path resolved for this locale. */
  navigation: z.record(z.string(), FrameMenu),
  places: z.partialRecord(z.enum(PLACES), z.array(PlacedPart)),
  alternates: z.array(Alternate),
  /** The canonical URL path, with the locale prefix when it isn't the default language. */
  canonical: z.string(),
  /** True only for a preview: the renderer shows a banner and the response is `no-store`. */
  preview: z.boolean(),
});
export type RenderInput = z.infer<typeof RenderInput>;

/**
 * What a path resolves to. In order: normalize (301 to the canonical form when it differs); take
 * the locale prefix (`/es/…`, else the default language); a published record at that path in that
 * locale; a redirect (a person's, or one left by a record that moved); the record in the default
 * language when this one has no variant (rendered in place, its canonical the default path); else
 * not found.
 */
export const Resolution = z.discriminatedUnion('type', [
  z.object({ type: z.literal('page'), input: RenderInput }),
  z.object({
    type: z.literal('redirect'),
    to: z.string(),
    status: z.union([z.literal(301), z.literal(302), z.literal(308)]),
  }),
  z.object({ type: z.literal('not_found') }),
]);
export type Resolution = z.infer<typeof Resolution>;

/** A redirect a person makes (or a moved record leaves): from a path to a path or a URL. */
export const ContentRedirect = z.object({
  from: zPath,
  to: z.string().min(1).max(2000),
  permanent: z.boolean(),
});
export type ContentRedirect = z.infer<typeof ContentRedirect>;

/**
 * Cache keys: `content:<release>:<output>:<locale>:<path or kind>`, with outputs `page`,
 * `listing`, `feed`, `sitemap`, `search`, `llms`. The release is in every key, so a deploy starts
 * a clean cache. Each entry also carries tags; a change purges by tag (`purgeTags`).
 */
export type CacheTag = `path:${string}:${string}` | `kind:${string}:${string}` | 'navigation';

/** What changed, as the cache sees it. */
export interface ContentChange {
  change: 'published' | 'unpublished' | 'rolled_back' | 'deleted' | 'navigation' | 'redirects';
  kind?: string;
  locale?: string;
  /** Every path the record had before and has after (a move clears both). */
  paths?: readonly string[];
}

/**
 * The tags a change purges. A record's change clears its paths and its kind's lists in its
 * locale (listings, feeds, and the pages that show a listing block of that kind carry its kind
 * tag); the sitemap, search and `llms.txt` carry every kind's tag. Navigation clears every page
 * (each shows the menus); redirects clear their paths only through `paths`.
 */
export function purgeTags(c: ContentChange): CacheTag[] {
  if (c.change === 'navigation') return ['navigation'];
  const locale = c.locale ?? '*';
  const tags: CacheTag[] = (c.paths ?? []).map((p) => `path:${locale}:${p}` as const);
  if (c.kind && c.change !== 'redirects') tags.push(`kind:${locale}:${c.kind}`);
  return tags;
}

/** Headers on every preview response: never stored by any cache, never indexed. */
export const PREVIEW_RESPONSE_HEADERS = {
  'cache-control': 'private, no-store',
  'x-robots-tag': 'noindex, nofollow',
} as const;
