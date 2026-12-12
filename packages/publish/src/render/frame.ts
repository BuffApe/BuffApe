// The public frame (P2): the head, the banner, the top bar (the product's name, the top menu or the
// docs tabs, search, the language switch), the layout's main part and the footer. Every layout and
// the not-found page sit in it. Places (CT7) and share tags (CT21) come from the sources.
import type { Place, RenderInput } from '@buffcore/contracts/content';
import type { App } from '@buffcore/server';
import { placePart } from '../seams/places.ts';
import { rendererCss } from './blocks.ts';
import { EMPTY, type Html, html, safeHref, trusted } from './html.ts';
import { absolute, isRtl, languageName, localePath, siteLocales } from './locales.ts';
import { type FrameLink, frameLinks, isHere } from './nav.ts';
import type { Menu, Sources } from './sources.ts';
import { FRAME_CSS } from './styles.ts';

/** A message in the reader's language. */
export type Words = (key: string, values?: Record<string, unknown>) => string;

/** What every part of the page reads. */
export interface View {
  app: App;
  input: RenderInput;
  t: Words;
  sources: Sources;
  /** The theme mode to draw, or null to follow the device's setting. */
  mode: 'light' | 'dark' | null;
  /** The record's path as the reader sees it, for "this page" in menus. */
  here: string;
  /** A live page's share tags (`shareTags`), read before rendering. */
  share?: Html | null;
}

/** The parts placed at one place in the frame (the seams: `frameParts`), consent kept. */
export function placed(view: View, at: Place): Html[] {
  const { app, input, t } = view;
  const page = { app, locale: input.locale, t, layout: input.layout, record: input.record };
  return (input.places[at] ?? []).map((p) =>
    placePart(p, at, (q) => view.sources.part(q, at, page)),
  );
}

/** A link's own language and direction, when its target is shown in place from another. */
export function linkLang(item: FrameLink, view: View): Html {
  if (!item.locale || item.locale === view.input.locale) return EMPTY;
  return html` lang="${item.locale}" dir="${isRtl(item.locale) ? 'rtl' : 'ltr'}"`;
}

export function link(item: FrameLink, view: View, className = 'pp-control'): Html {
  const current = isHere(item, view.here) ? 'page' : null;
  return html`<a class="${className}" href="${item.href ?? '#'}" ${current ? html`aria-current="page"` : ''} translate="no"${linkLang(item, view)}>${item.label}</a>`;
}

function banner(view: View): Html {
  const given = (view.input.navigation.top as Menu | undefined)?.banner;
  if (!given?.text) return EMPTY;
  const href = given.link ? safeHref(given.link.href) : null;
  const more = href ? html` <a href="${href}">${given.link?.label}</a>` : '';
  return html`<aside class="pp-banner"><p><span translate="no">${given.text}</span>${more}</p></aside>`;
}

export function search(view: View): Html {
  const action = view.sources.searchPath(view.input.locale, view.app);
  const label = view.t('publish.page.searchLabel');
  const target = action ? safeHref(action) : null;
  return html`<form class="pp-search" role="search" method="get"${target ? html` action="${target}"` : ''}><input type="search" name="q" aria-label="${label}" placeholder="${view.t('publish.page.search')}"></form>`;
}

function languages(view: View): Html {
  const { app, input } = view;
  const { all } = siteLocales(app);
  if (all.length < 2) return EMPTY;
  const path = input.record?.path ?? null;
  const items = all.map((locale) => {
    const alternate = input.alternates.find((a) => a.locale === locale);
    const href = alternate?.path ?? localePath(app, locale, path ?? '/');
    const current = locale === input.locale ? html` aria-current="true"` : '';
    return html`<li><a class="pp-control" href="${href}" hreflang="${locale}" lang="${locale}"${current}>${languageName(locale, locale)}</a></li>`;
  });
  return html`<details class="pp-lang"><summary class="pp-control" aria-label="${view.t('publish.page.language')}"><span class="pp-lang-name" translate="no">${languageName(input.locale, input.locale)}</span></summary><ul>${items}</ul></details>`;
}

/** The top bar; `tabs` is the docs layout's row of tabs, under it. */
export function topBar(view: View, tabs: Html = EMPTY): Html {
  const home = localePath(view.app, view.input.locale, '/');
  const docs = view.input.layout === 'docs';
  const menu = docs ? [] : frameLinks(view.input.navigation.top?.links);
  const nav = menu.length
    ? html`<nav class="pp-only-wide" aria-label="${view.t('publish.page.navMain')}"><ul class="pp-menu">${menu.map((l) => html`<li>${link(l, view)}</li>`)}</ul></nav>`
    : '';
  return html`<header class="pp-top"><div class="pp-bar"><a class="pp-brand" href="${home}"><span class="pp-mark" aria-hidden="true"></span><span translate="no">${view.app.name}</span></a>${nav}<span class="pp-grow"></span>${docs ? search(view) : ''}${languages(view)}${placed(view, 'top_bar_end')}</div>${tabs}</header>`;
}

function footer(view: View): Html {
  const links = frameLinks(view.input.navigation.footer?.links);
  const nav = links.length
    ? html`<nav aria-label="${view.t('publish.page.navFooter')}"><ul class="pp-menu">${links.map((l) => html`<li>${link(l, view)}</li>`)}</ul></nav>`
    : '';
  return html`<footer class="pp-foot"><span class="pp-brand" translate="no">${view.app.name}</span>${nav}${placed(view, 'footer')}</footer>`;
}

/** A `data-*` attribute's name: lowercase letters, digits and dashes. */
const DATA_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * The search box's script and styles, on a page that shows the box (the docs layout's top bar, the
 * not-found page): its first-party script deferred, with its `data-*`, and its CSS.
 */
function searchAssets(view: View): { css: string; script: Html } {
  const { input, sources, app } = view;
  const shown = input.layout === 'docs' || !input.record;
  const assets = shown ? sources.searchAssets(app, input.locale) : null;
  const src = assets ? safeHref(assets.script) : null;
  if (!assets || !src?.startsWith('/')) return { css: '', script: EMPTY };
  const data = Object.entries(assets.data)
    .filter(([name]) => DATA_NAME.test(name))
    .map(([name, value]) => html` data-${trusted(name)}="${value}"`);
  return { css: safeCss(assets.css), script: html`<script src="${src}" defer${data}></script>` };
}

function head(view: View, title: string, extra: Html = EMPTY): Html {
  const { app, input, sources } = view;
  const description = input.record?.summary;
  const indexed = !input.preview && input.status === 200;
  const alternates = input.alternates.map(
    (a) => html`<link rel="alternate" hreflang="${a.locale}" href="${absolute(app, a.path)}">`,
  );
  const fallback = siteLocales(app).fallback;
  const xDefault = input.alternates.find((a) => a.locale === fallback);
  const search = searchAssets(view);
  return html`<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>${description ? html`<meta name="description" content="${description}">` : ''}${indexed ? html`<link rel="canonical" href="${absolute(app, input.canonical)}">${alternates}${xDefault && alternates.length > 1 ? html`<link rel="alternate" hreflang="x-default" href="${absolute(app, xDefault.path)}">` : ''}` : html`<meta name="robots" content="noindex, nofollow">`}${indexed ? (view.share ?? '') : ''}<style>${{ html: safeCss(sources.themeCss(app)) }}${{ html: FRAME_CSS }}${{ html: safeCss(rendererCss(app)) }}${{ html: search.css }}</style>${search.script}${placed(view, 'head')}${extra}</head>`;
}

/** CSS kept inside its `<style>`: a value holding `</` could end the element, so it is refused whole. */
const safeCss = (css: string) => (css.includes('</') ? '' : css);

/** The whole document: the frame around `main`, with a piece's own `head` last in the head. */
export function frameDocument(
  view: View,
  main: Html,
  options: { title: string; tabs?: Html; head?: Html },
): string {
  const { input, t } = view;
  const dir = isRtl(input.locale) ? 'rtl' : 'ltr';
  const mode = view.mode ? html` data-mode="${view.mode}"` : '';
  const preview = input.preview
    ? html`<p class="pp-preview" role="status">${t('publish.page.preview')}</p>`
    : '';
  const page = html`<!doctype html><html lang="${input.locale}" dir="${dir}"${mode}>${head(view, options.title, options.head)}<body><a class="pp-skip" href="#main">${t('publish.page.skip')}</a><div class="pp-frame">${preview}${banner(view)}${topBar(view, options.tabs)}${placed(view, 'before_body')}<main id="main" class="pp-main">${main}</main>${placed(view, 'after_body')}${footer(view)}</div></body></html>`;
  return page.html;
}
