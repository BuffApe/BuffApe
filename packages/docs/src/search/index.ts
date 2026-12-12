// Docs search (CT24): Ctrl K over published docs. Postgres full-text search on live versions only,
// a JSON answer for the dialog, a results page without JavaScript, and the dialog's own script.

export {
  guarded,
  isRefusal,
  limited,
  MAX_RUNNING,
  overLimit,
  type Refusal,
  refusalAnswer,
  SEARCH_LIMIT,
} from './guard.ts';
export {
  docsSearchSource,
  SEARCH_JS,
  SEARCH_JSON,
  SEARCH_PATH,
  searchJson,
  searchPages,
  searchPathCheck,
  searchScript,
  searchSource,
} from './pages.ts';
export {
  MAX_QUERY,
  MAX_RESULTS,
  parts,
  readQuery,
  type SearchPart,
  type SearchResult,
  searchDocs,
} from './query.ts';
export { bySection, resultsMain, summaryOf } from './results.ts';
export { SEARCH_SCRIPT } from './script.ts';
export { SEARCH_CSS } from './styles.ts';
