// Docs search through the page door, signed out like every public page: the results as JSON for
// the dialog (`/docs/search.json?q=…&locale=…`), the results page without JavaScript
// (`/docs/search?q=…`, and `/es/docs/search` in each other language), and the dialog's script
// (`/docs/search.js`). Search answers are never kept (`no-store`), so a doc taken down leaves them
// at once. Each address may ask 30 times a minute, each process runs 4 searches at once
// (`guard.ts`). A doc can't be published at these paths (`searchPathCheck`).
import {
  localePath,
  notFoundInput,
  publishChecks,
  type RenderSource,
  renderFramed,
  renderSources,
  siteLocales,
} from '@buffcore/publish';
import type { App, Ctx, PageApp, PageDef, PageHtml, PageRequest } from '@buffcore/server';
import { DOC_KIND, DOCS_PREFIX } from '../kind/index.ts';
import { COPY_CSS } from '../llms/copy.ts';
import { COPY_SCRIPT } from '../llms/copy-script.ts';
import { sharingLiveDocs } from '../nav/source.ts';
import { guarded, isRefusal, limited, refusalAnswer } from './guard.ts';
import { readQuery, searchDocs } from './query.ts';
import { resultsMain, summaryOf } from './results.ts';
import { SEARCH_SCRIPT } from './script.ts';
import { SEARCH_CSS } from './styles.ts';

export const SEARCH_PATH = `${DOCS_PREFIX}/search`;
export const SEARCH_JSON = `${SEARCH_PATH}.json`;
export const SEARCH_JS = `${SEARCH_PATH}.js`;

const NOT_KEPT = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };

/** The language asked for, if the product serves it; else its default one. */
function served(app: Pick<App, 'product'>, asked: string | null): string {
  const { all, fallback } = siteLocales(app);
  return asked && all.includes(asked) ? asked : fallback;
}

/** The results as JSON: `{ locale, summary, results }`, each result's text in parts, never HTML. */
export async function searchJson(request: PageRequest, ctx: Ctx): Promise<PageHtml> {
  const locale = served(ctx.app, request.query.get('locale'));
  const t = ctx.app.i18n.forLocale(locale);
  const results = await guarded(request, ctx, () =>
    searchDocs(ctx, request.query.get('q') ?? '', locale),
  );
  if (isRefusal(results)) return refusalAnswer(results, t(results.message), 'json', locale);
  const summary = summaryOf(t, results.length);
  return {
    status: 200,
    type: 'application/json',
    html: JSON.stringify({ locale, summary, results }),
    headers: { ...NOT_KEPT, 'content-language': locale },
  };
}

/**
 * The results page in `locale`, in the docs frame: the menu and the search read the live docs
 * once. Its frame's input is the not-found page's, so its head says `noindex` with no canonical.
 */
const resultsPage =
  (locale: string) =>
  async (request: PageRequest, given: Ctx): Promise<PageHtml> => {
    const ctx = sharingLiveDocs(given);
    const q = readQuery(request.query.get('q') ?? '');
    const t = ctx.app.i18n.forLocale(locale);
    const results = await guarded(request, ctx, () => searchDocs(ctx, q, locale));
    if (isRefusal(results)) return refusalAnswer(results, t(results.message), 'html', locale);
    const action = localePath(ctx.app, locale, SEARCH_PATH);
    const main = resultsMain({ t, locale, action, q, results });
    const input = await notFoundInput(ctx, locale, SEARCH_PATH);
    return {
      status: 200,
      html: renderFramed(ctx, input, main, t('docs.search.page')),
      headers: { ...NOT_KEPT, 'content-language': locale },
    };
  };

/** The dialog's script and the copy menu's: the same for every language and reader, kept briefly. */
export async function searchScript(request: PageRequest, ctx: Ctx): Promise<PageHtml> {
  const refused = await limited(request, ctx);
  if (refused) {
    const { fallback } = siteLocales(ctx.app);
    return refusalAnswer(
      refused,
      ctx.app.i18n.forLocale(fallback)(refused.message),
      'text',
      fallback,
    );
  }
  return {
    status: 200,
    type: 'text/javascript',
    html: SEARCH_SCRIPT + COPY_SCRIPT,
    headers: { 'cache-control': 'public, max-age=300' },
  };
}

/** The paths docs search answers, as a doc's path: never publishable. */
const TAKEN = [SEARCH_PATH, SEARCH_JSON, SEARCH_JS];

/** Refuses publishing a doc at a path search answers (`docs.search.pathTaken`). */
export const searchPathCheck = publishChecks.add({
  'docs.search_path': async (_ctx, record) =>
    record.kind === DOC_KIND && TAKEN.includes(record.content.path.toLowerCase())
      ? 'docs.search.pathTaken'
      : null,
});

/** The search's paths: the JSON and the script once, the results page in every language. */
export function searchPages(app: PageApp): PageDef[] {
  return [
    { path: SEARCH_JSON, handler: searchJson },
    { path: SEARCH_JS, handler: searchScript },
    ...siteLocales(app).all.map((locale) => ({
      path: localePath(app as App, locale, SEARCH_PATH).toLowerCase(),
      handler: resultsPage(locale),
    })),
  ];
}

/** The search box's target and the dialog's script, words and styles, in the reader's language. */
export const searchSource: RenderSource = {
  searchPath: (locale, app) => localePath(app, locale, SEARCH_PATH),
  searchAssets: (app, locale) => {
    const t = app.i18n.forLocale(locale);
    const word = (key: string) => t(`docs.search.${key}`);
    const words = ['label', 'move', 'open', 'close', 'enter', 'cancel', 'error'];
    return {
      script: SEARCH_JS,
      data: { json: SEARCH_JSON, locale, ...Object.fromEntries(words.map((k) => [k, word(k)])) },
      css: `${SEARCH_CSS}${COPY_CSS}`,
    };
  },
};

/** The render source docs search adds to publish. */
export const docsSearchSource = renderSources.add({ 'docs.search': searchSource });
