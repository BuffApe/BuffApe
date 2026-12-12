// The search and share tags in a live page's head (CT21): Open Graph, the card, and structured
// data. The title, description and canonical link are the frame's own. The picture is the page's
// own (`fields.shareImage`, else a post's `fields.cover`), else the default share image.
import { zId } from '@buffcore/contracts';
import type { Ctx } from '@buffcore/server';
import { type Html, html } from '../render/html.ts';
import { absolute } from '../render/locales.ts';
import type { SourceInput } from '../render/sources.ts';
import { articleData, breadcrumbData, jsonLd } from './json-ld.ts';
import { defaultShareImage } from './settings.ts';

type SharedPage = SourceInput & { record: NonNullable<SourceInput['record']> };

/** A field holding an upload's ID, or null. */
const uploadIn = (value: unknown) => (zId.safeParse(value).success ? (value as string) : null);

/** Open Graph's form of a language: `pt-BR` is `pt_BR`. */
const ogLocale = (locale: string) => locale.replace('-', '_');

/** The upload a page's card shows: its own, a post's cover, else the default; or none. */
export async function shareImageOf(ctx: Ctx, page: SharedPage): Promise<string | null> {
  const { fields } = page.record;
  return (
    uploadIn(fields.shareImage) ??
    (page.layout === 'blog' ? uploadIn(fields.cover) : null) ??
    (await defaultShareImage(ctx.em))
  );
}

/** A live page's share tags, with `mediaUrl` giving its picture's address. */
export async function shareTags(
  ctx: Ctx,
  page: SharedPage,
  mediaUrl: (uploadId: string) => string | null,
): Promise<Html> {
  const { app } = ctx;
  const { record } = page;
  const url = absolute(app, page.canonical);
  const uploadId = await shareImageOf(ctx, page);
  const path = uploadId ? mediaUrl(uploadId) : null;
  const image = path ? absolute(app, path) : null;
  const article = page.layout === 'blog';
  const description = record.summary;
  const prop = (name: string, value: string | null | undefined) =>
    value ? html`<meta property="${name}" content="${value}">` : '';
  const card = (name: string, value: string | null | undefined) =>
    value ? html`<meta name="${name}" content="${value}">` : '';
  const others = page.alternates.filter((a) => a.locale !== record.locale);
  const data = article
    ? articleData(app, record, { url, image })
    : page.layout === 'docs'
      ? await breadcrumbData(app, ctx.em, record)
      : null;
  return html`${prop('og:type', article ? 'article' : 'website')}${prop('og:site_name', app.name)}${prop('og:title', record.title)}${prop('og:description', description)}${prop('og:url', url)}${prop('og:locale', ogLocale(record.locale))}${others.map((a) => prop('og:locale:alternate', ogLocale(a.locale)))}${prop('og:image', image)}${article ? prop('article:published_time', record.publishedAt) : ''}${card('twitter:card', image ? 'summary_large_image' : 'summary')}${card('twitter:title', record.title)}${card('twitter:description', description)}${card('twitter:image', image)}${data ? jsonLd(data) : ''}`;
}
