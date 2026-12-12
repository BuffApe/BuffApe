// The search results page without JavaScript (`/docs/search?q=…`): the query in a plain GET form,
// then the results grouped by tab, as the Ctrl K dialog shows them. Every value is escaped; a
// match is a `<mark>` around escaped text.
import { type Html, html } from '@buffcore/publish';
import type { SearchPart, SearchResult } from './query.ts';

export type Words = (key: string, values?: Record<string, unknown>) => string;

/** Results by section, sections in the order their best result comes. */
export function bySection(results: readonly SearchResult[]): [string, SearchResult[]][] {
  const out = new Map<string, SearchResult[]>();
  for (const result of results) {
    const list = out.get(result.section) ?? [];
    list.push(result);
    out.set(result.section, list);
  }
  return [...out];
}

const marked = (pieces: readonly SearchPart[]) =>
  pieces.map((p) => (p.match ? html`<mark>${p.text}</mark>` : p.text));

/** What a search found, in words: "4 results", or that nothing matched. */
export const summaryOf = (t: Words, count: number) =>
  count ? t('docs.search.results', { count }) : t('docs.search.none');

function hit(result: SearchResult, locale: string): Html {
  const lang = result.locale === locale ? '' : html` lang="${result.locale}" dir="auto"`;
  return html`<li><a class="dc-hit" href="${result.path}"${lang}><span class="dc-hit-main"><span class="dc-hit-title">${marked(result.title)}</span><span class="dc-hit-text">${marked(result.snippet)}</span></span></a></li>`;
}

/** The results page's main part. `action` is this page's path in the reader's language. */
export function resultsMain(input: {
  t: Words;
  locale: string;
  action: string;
  q: string;
  results: readonly SearchResult[];
}): Html {
  const { t, locale, action, q, results } = input;
  const label = t('docs.search.label');
  const said = q
    ? html`<p class="pp-muted" role="status">${summaryOf(t, results.length)}</p>`
    : html`<p class="pp-muted">${t('docs.search.prompt')}</p>`;
  const groups = bySection(results).map(
    ([section, list]) =>
      html`<section class="dc-results-group"><h2 class="pp-label">${section}</h2><ul>${list.map((r) => hit(r, locale))}</ul></section>`,
  );
  return html`<section class="dc-results"><h1 class="pp-title">${label}</h1><form class="dc-results-form" role="search" method="get" action="${action}"><input type="search" name="q" value="${q}" maxlength="100" aria-label="${label}"><button class="pp-control" type="submit">${t('docs.search.page')}</button></form>${said}${groups}</section>`;
}
