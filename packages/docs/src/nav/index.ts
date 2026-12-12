// Docs navigation: the `docs` menu (tabs, groups, the sidebar) built from live docs, and keeping
// it fresh in every language. Publish's docs layout draws it, with "On this page" and previous
// and next.
export { docsMenus, docsNavSource, liveDocs, MAX_DOCS, sharingLiveDocs } from './source.ts';
export { byPlace, docsFor, docsMenu, type MenuOptions, type NavDoc } from './tree.ts';
