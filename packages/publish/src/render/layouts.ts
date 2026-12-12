// The three layouts (P2) and the not-found page, each the main part of the frame: docs (sidebar,
// reading column, "On this page", previous and next), post (byline, cover, topics) and page
// (sections). At a phone's width the sidebar and "On this page" are `<details>`: no JavaScript.
import type { RenderInput } from '@buffcore/contracts/content';
import { renderBody } from './blocks.ts';
import { type OutlineEntry, outline } from './core-blocks.ts';
import { link, linkLang, search, type View } from './frame.ts';
import { EMPTY, type Html, html } from './html.ts';
import { isRtl, languageName, localePath } from './locales.ts';
import { docsNav, type FrameLink, frameLinks } from './nav.ts';

type PageRecord = NonNullable<RenderInput['record']>;

/** The content's own language and direction, when it isn't the frame's (shown in place). */
function own(view: View, record: PageRecord): Html {
  if (record.locale === view.input.locale) return EMPTY;
  return html` lang="${record.locale}" dir="${isRtl(record.locale) ? 'rtl' : 'ltr'}"`;
}

function body(view: View, record: PageRecord, entries: OutlineEntry[], first = 0): Html {
  const anchors = new Map(entries.map((e) => [e.index, e.id]));
  const log = view.app.log.child({ record: record.itemId, kind: record.kind });
  return renderBody(view.app, log, record.body, {
    first,
    anchors,
    mediaUrl: view.sources.mediaUrl,
    locale: view.input.locale,
    t: view.t,
  });
}

/** "This page is in English. It isn't translated yet." on a page shown in the default language. */
function fallbackNote(view: View, record: PageRecord): Html {
  if (record.locale === view.input.locale) return EMPTY;
  const language = languageName(record.locale, view.input.locale);
  return html`<p class="pp-note" role="note"><strong>${view.t('publish.page.fallback', { language })}</strong> ${view.t('publish.page.fallbackMore')}</p>`;
}

const day = (view: View, iso: string) =>
  new Intl.DateTimeFormat(view.input.locale, { dateStyle: 'long' }).format(new Date(iso));

function dateOf(view: View, iso: string | null): Html {
  return iso ? html`<time datetime="${iso}">${day(view, iso)}</time>` : EMPTY;
}

function articleHead(view: View, record: PageRecord, label: Html = EMPTY, tools?: Html): Html {
  const title = html`<h1 class="pp-title" translate="no"${own(view, record)}>${record.title}</h1>`;
  return html`<header>${fallbackNote(view, record)}${label}${tools ? html`<div class="pp-head-row">${title}<div class="pp-tools">${tools}</div></div>` : title}${record.summary ? html`<p class="pp-lead" translate="no"${own(view, record)}>${record.summary}</p>` : ''}</header>`;
}

/** The tools a source puts beside a docs page's title (docs' copy-page menu); none on a preview. */
function tools(view: View, record: PageRecord): Html | undefined {
  if (view.input.preview) return undefined;
  return view.sources.pageTools(view.app, { locale: view.input.locale, record }) ?? undefined;
}

function sidebarLinks(view: View, links: FrameLink[]): Html {
  const loose = (l: FrameLink) => html`<li>${link(l, view, '')}</li>`;
  return html`${links.map((l) =>
    l.children.length
      ? html`<div class="pp-group"><p class="pp-label" translate="no"${linkLang(l, view)}>${l.label}</p><ul>${l.children.map(loose)}</ul></div>`
      : html`<ul>${loose(l)}</ul>`,
  )}`;
}

/** The headings, marked with the content's own language when it differs from the frame's. */
function toc(entries: OutlineEntry[], lang: Html): Html {
  const shown = entries.filter((e) => e.level <= 3);
  if (!shown.length) return EMPTY;
  return html`<ul${lang}>${shown.map((e) => html`<li class="pp-l${e.level}"><a href="#${e.id}" translate="no">${e.text}</a></li>`)}</ul>`;
}

function turn(view: View, to: FrameLink | null, rel: 'prev' | 'next'): Html {
  if (!to?.href) return EMPTY;
  return html`<a href="${to.href}" rel="${rel}"><span class="pp-muted">${view.t(`publish.page.${rel}`)}</span><strong translate="no"${linkLang(to, view)}>${to.label}</strong></a>`;
}

export function docsLayout(view: View, record: PageRecord): { main: Html; tabs: Html } {
  const entries = outline(record.body);
  const nav = docsNav(frameLinks(view.input.navigation.docs?.links), view.here);
  const t = view.t;
  const tab = (l: FrameLink) => {
    const href = l.href ?? '#';
    const on = l === nav.active ? html` aria-current="page"` : '';
    return html`<a class="pp-control" href="${href}"${on} translate="no"${linkLang(l, view)}>${l.label}</a>`;
  };
  const tabs =
    nav.tabs.length > 1
      ? html`<nav class="pp-tabs" aria-label="${t('publish.page.navTabs')}">${nav.tabs.map(tab)}</nav>`
      : EMPTY;
  const side = sidebarLinks(view, nav.sidebar);
  const contents = toc(entries, own(view, record));
  const pager =
    nav.prev || nav.next
      ? html`<nav class="pp-pager" aria-label="${t('publish.page.pager')}">${turn(view, nav.prev, 'prev')}${turn(view, nav.next, 'next')}</nav>`
      : '';
  const group = nav.active
    ? html`<p class="pp-label" translate="no"${linkLang(nav.active, view)}>${nav.active.label}</p>`
    : EMPTY;
  const updated = record.publishedAt
    ? html`<p class="pp-muted">${t('publish.page.updated', { date: day(view, record.publishedAt) })}</p>`
    : '';
  const main = html`<div class="pp-docs">${
    nav.sidebar.length
      ? html`<aside class="pp-side pp-only-wide"><nav aria-label="${t('publish.page.navDocs')}">${side}</nav></aside>`
      : html`<span class="pp-only-wide"></span>`
  }<article class="pp-article">${articleHead(view, record, group, tools(view, record))}${
    nav.sidebar.length
      ? html`<details class="pp-side pp-only-phone"><summary>${t('publish.page.menu')}</summary><nav aria-label="${t('publish.page.navDocs')}">${side}</nav></details>`
      : ''
  }${contents.html ? html`<details class="pp-toc pp-only-phone"><summary>${t('publish.page.toc')}</summary>${contents}</details>` : ''}<div class="pp-body"${own(view, record)}>${body(view, record, entries)}</div>${updated}${pager}</article>${
    contents.html
      ? html`<aside class="pp-toc pp-only-wide"><nav aria-label="${t('publish.page.toc')}"><p class="pp-label">${t('publish.page.toc')}</p>${contents}</nav></aside>`
      : html`<span class="pp-only-wide"></span>`
  }</div>`;
  return { main, tabs };
}

/** A post's optional fields, as a blog kind (CT17) names them. */
function postFields(record: PageRecord) {
  const f = record.fields;
  const author = typeof f.author === 'string' ? f.author : null;
  const topics = Array.isArray(f.topics)
    ? f.topics.filter((x): x is string => typeof x === 'string')
    : [];
  const cover = typeof f.cover === 'string' ? f.cover : null;
  return { author, topics, cover };
}

/** The cover: the post's picture, or one drawn from the theme's colors. */
function cover(view: View, uploadId: string | null): Html {
  const src = uploadId ? view.sources.mediaUrl(uploadId) : null;
  if (src) return html`<figure class="pp-cover"><img src="${src}" alt=""></figure>`;
  const dot = (size: string, color: string, place: string) =>
    html`<span class="pp-dot" style="inline-size:${size};background:var(--${color});${place}"></span>`;
  return html`<div class="pp-cover" aria-hidden="true">${dot('40%', 'brand-tint-strong', 'inset-block-start:-10%;inset-inline-start:8%')}${dot('28%', 'brand-solid', 'inset-block-end:-6%;inset-inline-end:12%')}${dot('12%', 'brand-border', 'inset-block-start:20%;inset-inline-end:38%')}</div>`;
}

export function postLayout(view: View, record: PageRecord): Html {
  const { author, topics, cover: picture } = postFields(record);
  const byline = html`<div class="pp-byline">${author ? html`<span class="pp-avatar" aria-hidden="true" translate="no">${author.slice(0, 1)}</span>` : ''}<span>${author ? html`<strong translate="no">${author}</strong><br>` : ''}<span class="pp-muted">${dateOf(view, record.publishedAt)}</span></span></div>`;
  const tags = topics.length
    ? html`<footer><p class="pp-label">${view.t('publish.page.topics')}</p><ul class="pp-topics"${own(view, record)}>${topics.map((x) => html`<li translate="no">${x}</li>`)}</ul></footer>`
    : '';
  return html`<article class="pp-narrow">${articleHead(view, record)}${byline}${cover(view, picture)}<div class="pp-body"${own(view, record)}>${body(view, record, outline(record.body))}</div>${tags}</article>`;
}

/**
 * A page: its body in sections, each heading starting a new one. Each block is rendered at its
 * place in the record (`first`), so a block knows whether it opens the page (a site's hero).
 */
export function pageLayout(view: View, record: PageRecord): Html {
  const entries = outline(record.body);
  const rendered = record.body.map((block, i) =>
    body(
      view,
      { ...record, body: [block] },
      entries.filter((e) => e.index === i),
      i,
    ),
  );
  const sections: Html[][] = [];
  let section: Html[] = [];
  record.body.forEach((block, i) => {
    if (block.type === 'heading' && section.length) {
      sections.push(section);
      section = [];
    }
    const part = rendered[i] as Html;
    if (part.html) section.push(part);
  });
  sections.push(section);
  return html`<article class="pp-page">${articleHead(view, record)}${sections.filter((s) => s.length).map((s) => html`<section class="pp-section pp-body"${own(view, record)}>${s}</section>`)}</article>`;
}

export function notFoundLayout(view: View): Html {
  const t = view.t;
  const home = localePath(view.app, view.input.locale, '/');
  return html`<section class="pp-missing"><p class="pp-label">${t('publish.page.missingCode')}</p><h1 class="pp-title">${t('publish.page.missingTitle')}</h1><p class="pp-lead">${t('publish.page.missingText')}</p>${search(view)}<a class="pp-control" href="${home}">${t('publish.page.missingHome')}</a></section>`;
}
