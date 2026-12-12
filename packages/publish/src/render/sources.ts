// What the renderer takes from other slices, through one registry with empty defaults, so pages
// render before those slices land: menus (navigation's storage, CT13), the product's theme tokens,
// an upload's public URL (media, CT12), the parts placed in the frame (the seams, CT7) and the
// share tags in the head (CT21). The first source that answers a question wins.
import type {
  Layout,
  Navigation,
  NavLinkShape,
  Place,
  PlacedPart,
  RenderInput,
} from '@buffcore/contracts/content';
import { type App, type Ctx, has, registry } from '@buffcore/server';
import { previewMediaPath, publicMediaPath } from '../media/public.ts';
import { type PartPage, partMarkup, placedParts } from '../seams/places.ts';
import { shareTags } from '../seo/share.ts';
import type { Html } from './html.ts';

/** The banner the top menu may carry (P2: an optional field on the `top` menu). */
export interface MenuBanner {
  text: string;
  link?: { label: string; href: string };
}

/**
 * A menu's link. `locale` names the language of a target shown in place from another language
 * (the frame marks its label with `lang`); absent, it is the page's.
 */
export interface MenuLink extends NavLinkShape {
  locale?: string;
  children?: MenuLink[];
}

/**
 * A menu as the frame shows it. Its links' `href` is already resolved for the locale: a path on
 * this site (`/docs/install`, prefixed for a language that isn't the default) or an outside URL.
 */
export type Menu = Omit<Navigation, 'links'> & { links: MenuLink[]; banner?: MenuBanner };

/** A page about to render: a record's, or the not-found page's. */
export type SourceInput = Pick<RenderInput, 'layout' | 'canonical' | 'alternates'> & {
  locale: string;
  record: RenderInput['record'] | null;
};

export interface RenderSource {
  /**
   * The menus by key (`top`, `docs`, `footer`) in a locale, for a page in `layout`. CT13 stores
   * them; a piece may build its own (docs builds `docs`). Every source's menus are merged, and for
   * each key the last source that has it wins: a piece comes after publish, so a menu it generates
   * (docs' `docs`) wins over one an owner stored under the same key.
   */
  menus?(ctx: Ctx, locale: string, layout: Layout): Promise<Readonly<Record<string, Menu>>>;
  /** The product's theme as CSS custom properties, light and dark (`toCss(theme)`). */
  themeCss?(app: App): string;
  /** An upload's public URL, or null while it has none (CT12's media library). */
  mediaUrl?(uploadId: string): string | null;
  /** The parts placed in the frame, by place. Without a source, the `frameParts` registry's. */
  places?(ctx: Ctx, locale: string, layout: Layout): Promise<RenderInput['places']>;
  /** One placed part's markup, or null to leave it out. Without a source, its `frameParts` entry's. */
  part?(placed: PlacedPart, place: Place, page: PartPage): Html | null;
  /**
   * The share tags for a live page's head (CT21): Open Graph, the card, structured data. Without a
   * source, publish's own (`seo/share.ts`).
   */
  shareTags?(ctx: Ctx, page: SourceInput): Promise<Html | null>;
  /** Where the search box sends its query (CT24); without one, the box stays on the page. */
  searchPath?(locale: string, app: App): string | null;
  /** What a page with the search box loads for it (docs' Ctrl K dialog), or null. */
  searchAssets?(app: App, locale: string): SearchAssets | null;
  /**
   * Tools beside a live docs page's title (docs' copy-page menu), escaped markup, or null. Never
   * asked for a preview.
   */
  pageTools?(app: App, page: { locale: string; record: PageRecord }): Html | null;
}

/** A page's record, as the layouts draw it. */
export type PageRecord = NonNullable<RenderInput['record']>;

/**
 * The search box's own script and styles. The script is first-party, served from this site
 * (`script-src 'self'`), loaded with `defer`; its `data` become `data-*` attributes on its tag
 * (lowercase names: its words, its endpoint). Its CSS goes in the head beside the frame's.
 */
export interface SearchAssets {
  script: string;
  data: Readonly<Record<string, string>>;
  css: string;
}

/** The sources, by a key of the adder's choosing. */
export const renderSources = registry<RenderSource>('publish.sources');

/**
 * The parts the product placed with `frameParts` (the seams): the answer for places and parts
 * while no source gives its own.
 */
const PARTS: Pick<Sources, 'places' | 'part'> = {
  places: (ctx, _locale, layout) => placedParts(ctx, layout),
  part: (placed, _place, page) => partMarkup(placed, page),
};

/** Every question a source answers, each with an answer. */
export type Sources = Required<RenderSource>;

/** The answers while no source gives one: no menus, places, theme, media, share tags or search. */
export const NO_SOURCES: Sources = {
  menus: async () => ({}),
  themeCss: () => '',
  mediaUrl: () => null,
  places: async () => ({}),
  part: () => null,
  shareTags: async () => null,
  searchPath: () => null,
  searchAssets: () => null,
  pageTools: () => null,
};

/** Every source's menus, merged by key: the last source that has a key wins (`menus`). */
function mergedMenus(given: readonly RenderSource[]): Sources['menus'] {
  const asked = given.flatMap((s) => (s.menus ? [s.menus.bind(s)] : []));
  return async (ctx, locale, layout) => {
    const all = await Promise.all(asked.map((menus) => menus(ctx, locale, layout)));
    return Object.assign({}, ...all);
  };
}

/**
 * Publish's own answers, under any source's: content media at their public path (`/media/<id>`;
 * in a preview, uploads' signed-in address, since a draft's images aren't public), and the share
 * tags, drawn with whichever `mediaUrl` answers.
 */
function own(
  app: App,
  preview: boolean,
  all: () => Sources,
): Pick<Sources, 'mediaUrl' | 'shareTags'> {
  const media = has(app, 'uploads');
  return {
    mediaUrl: (id) => (media ? (preview ? previewMediaPath : publicMediaPath)(id) : null),
    shareTags: (ctx, page) =>
      page.record
        ? shareTags(ctx, { ...page, record: page.record }, all().mediaUrl)
        : Promise.resolve(null),
  };
}

/**
 * Every source the renderer reads: for each question, the first source that answers it; the
 * menus, every source's, the last winning a key.
 */
export function sourcesOf(app: App, preview = false): Sources {
  const given = [...renderSources.entries(app).values()];
  const all: Sources = Object.assign({}, NO_SOURCES, PARTS);
  return Object.assign(
    all,
    own(app, preview, () => all),
    ...[...given].reverse(),
    {
      menus: mergedMenus(given),
    },
  ) as Sources;
}
