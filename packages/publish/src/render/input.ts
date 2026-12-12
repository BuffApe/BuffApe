// What a page renders from (contract 3's `RenderInput`): a record's version, its layout, the menus,
// the frame's places, its other languages and its canonical path, in the language the reader asked
// for; or, for a path with no page, the same frame with no record and status 404.
import type { Body, Layout, RenderInput } from '@buffcore/contracts/content';
import type { Ctx } from '@buffcore/server';
import { currentBody } from '../blocks/check.ts';
import { recordKindOf, recordKinds } from '../records/kinds.ts';
import { localePath, siteLocales } from './locales.ts';
import { type Live, variantsOf } from './resolve.ts';
import { sourcesOf } from './sources.ts';

async function frame(ctx: Ctx, locale: string, layout: Layout) {
  const sources = sourcesOf(ctx.app);
  const [navigation, places] = await Promise.all([
    sources.menus(ctx, locale, layout),
    sources.places(ctx, locale, layout),
  ]);
  return { navigation: { ...navigation }, places };
}

/** A record's page: its version (live, or a draft only for a preview) and everything around it. */
export async function recordInput(
  ctx: Ctx,
  shown: Live,
  options: { locale: string; preview: boolean },
): Promise<RenderInput> {
  const { app, em } = ctx;
  const { item, version, content } = shown;
  const { layout } = recordKindOf(app, item.kind);
  const { locale } = options;
  // Only the product's own languages: a variant in one it doesn't serve has no page to point at.
  const served = siteLocales(app).all;
  const variants = options.preview
    ? []
    : (await variantsOf(app, em, item)).filter((v) => served.includes(v.item.locale));
  return {
    record: {
      itemId: item.id,
      kind: item.kind,
      locale: item.locale,
      path: content.path,
      versionNo: version.versionNo,
      title: content.title,
      summary: content.summary ?? null,
      fields: { ...content.fields },
      body: currentBody(app, content.body) as Body,
      publishedAt: version.publishedAt?.toISOString() ?? null,
    },
    layout,
    ...(await frame(ctx, locale, layout)),
    alternates: variants
      .map((v) => ({ locale: v.item.locale, path: localePath(app, v.item.locale, v.content.path) }))
      .sort((a, b) => a.locale.localeCompare(b.locale)),
    canonical: localePath(app, item.locale, content.path),
    preview: options.preview,
    locale,
    status: 200,
  };
}

/** The layout a path's frame takes: the kind's whose prefix holds it, else the site's. */
function layoutAt(ctx: Ctx, path: string): Layout {
  for (const def of recordKinds.entries(ctx.app).values()) {
    const prefix = def.pathPrefix;
    if (prefix && (path === prefix || path.startsWith(`${prefix}/`))) return def.layout;
  }
  return 'site';
}

/** The not-found page: the frame in the reader's language, no record, status 404. */
export async function notFoundInput(ctx: Ctx, locale: string, path: string): Promise<RenderInput> {
  const layout = layoutAt(ctx, path);
  return {
    record: null,
    layout,
    ...(await frame(ctx, locale, layout)),
    alternates: [],
    canonical: localePath(ctx.app, locale, path),
    preview: false,
    locale,
    status: 404,
  };
}
