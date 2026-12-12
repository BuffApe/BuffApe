// P2's "Copy page" button and its menu, beside a live doc's title: copy as Markdown, view as
// Markdown. Without JavaScript the button is a link to the page's `.md` and the menu a `<details>`
// list. With docs' first-party script (`copy-script.ts`, served in `/docs/search.js`) "Copy" fetches
// the `.md` and puts it on the clipboard. "Open in an AI chat" opens the one chat the owner sets up
// and is hidden until one is set (P2's answer); nothing sets one yet, so it isn't drawn.
import { html, localePath, type RenderSource, renderSources } from '@buffcore/publish';
import type { App } from '@buffcore/server';
import { icon } from '../blocks/icons.ts';
import { DOC_KIND } from '../kind/index.ts';
import { MD } from './pages.ts';

/** The menu for a doc shown to a reader of `locale`: its `.md` at the reader's path. */
export function copyMenu(app: App, locale: string, path: string) {
  const t = app.i18n.forLocale(locale);
  const word = (key: string) => t(`docs.copy.${key}`);
  const href = `${localePath(app, locale, path)}${MD}`;
  const item = (key: string, name: 'copy' | 'file-text', copy: boolean) =>
    html`<a class="dc-copy-item" href="${href}"${copy ? html` data-copy-md` : ''}>${icon(name, 'sm')}<span><strong>${word(key)}</strong><span>${word(`${key}Sub`)}</span></span></a>`;
  return html`<div class="dc-copy" data-copied="${word('copied')}" data-failed="${word('failed')}"><a class="pp-control dc-copy-main" href="${href}" data-copy-md>${icon('copy', 'sm')}<span class="dc-copy-label">${word('button')}</span></a><details class="dc-copy-more"><summary class="pp-control" aria-label="${word('more')}" title="${word('more')}">${icon('chevron-down', 'sm')}</summary><div class="dc-copy-menu">${item('markdown', 'copy', true)}${item('view', 'file-text', false)}</div></details><span class="dc-copy-status" role="status" aria-live="polite"></span></div>`;
}

/** The copy menu on a docs page; other kinds' pages get none. */
export const copySource: RenderSource = {
  pageTools: (app, { locale, record }) =>
    record.kind === DOC_KIND ? copyMenu(app, locale, record.path) : null,
};

/** The render source the copy menu adds to publish. */
export const docsCopySource = renderSources.add({ 'docs.copy': copySource });

const PHONE = 599;
const HAIRLINE = 'var(--border-width-hairline) solid var(--border-hairline)';

/** The menu's look (P2): semantic tokens and logical properties, so themes and RTL follow. */
export const COPY_CSS = `
.dc-copy{position:relative;display:inline-flex}
.dc-copy .pp-control{background:var(--surface-panel);border-color:var(--border-control);color:var(--text-strong)}
.dc-copy-main{border-start-end-radius:0;border-end-end-radius:0}
.dc-copy-more>summary{list-style:none;padding-inline:var(--space-2);border-start-start-radius:0;border-end-start-radius:0;border-inline-start-width:0}
.dc-copy-more>summary::-webkit-details-marker{display:none}
.dc-copy-more[open]>summary{background:var(--surface-selected)}
.dc-copy-menu{position:absolute;inset-block-start:calc(100% + var(--space-1));inset-inline-end:0;z-index:2;inline-size:20rem;max-inline-size:calc(100vw - 2 * var(--space-4));display:grid;padding:var(--space-1);background:var(--surface-overlay);border:${HAIRLINE};border-radius:var(--radius-overlay);box-shadow:var(--shadow-overlay)}
.dc-copy-item{display:flex;align-items:flex-start;gap:var(--space-3);padding:var(--space-3);border-radius:var(--radius-sm);color:var(--text-muted);text-decoration:none}
.dc-copy-item:hover,.dc-copy-item:focus-visible{background:var(--surface-hover)}
.dc-copy-item>svg{flex:none;margin-block-start:var(--space-1)}
.dc-copy-item>span{display:grid}
.dc-copy-item strong{color:var(--text-strong);font-size:var(--font-size-body-sm);font-weight:var(--weight-semibold)}
.dc-copy-item span span{font-size:var(--font-size-body-sm)}
.dc-copy-status{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.dc-copy-failed .dc-copy-status{inset-block-start:calc(100% + var(--space-1));inset-inline-end:0;inline-size:auto;block-size:auto;overflow:visible;clip-path:none;color:var(--error-ink);font-size:var(--font-size-body-sm)}
@media (max-width:${PHONE}px){
.dc-copy-menu,.dc-copy-failed .dc-copy-status{inset-inline-end:auto;inset-inline-start:0}
}
`;
