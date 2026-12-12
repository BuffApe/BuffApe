# @buffcore/docs

An extension (docs/EXTENSIONS.md): documentation pages, built on `@buffcore/publish`. A product adds it with publish; it holds no tables of its own and calls no outside host (`reads: []`, `hosts: []`).

- **Install:** grant both, publish with its media kind: `extensions: { publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] }, docs: { package: '@buffcore/docs', reads: [], hosts: [] } }`.

## The doc kind (`src/kind/`)

- A doc is a publish record of kind `docs.doc`, in the docs layout, at a path under `/docs`. The docs home is the doc whose path is `/docs` itself. Each of the product's other languages has its own prefix (`/es/docs/…`); a page with no translation shows the default language's in place, as publish does.
- Its title and summary are the record's. Its fields: `group` (the sidebar group it belongs to) and `order` (its place, lowest first), both optional; the navigation reads them.
- Writing, publishing, history and preview are publish's (`publish.create_record`, `publish.publish_record` and the rest), with publish's roles and dials.

## Blocks (`src/blocks/`)

A doc's body uses publish's core blocks (paragraph, heading, image) and these, each at version 1, with a strict settings schema the editor's generic form reads and a label (`docs.blocks.<name>`):

| Type | Settings | On the page |
|---|---|---|
| `docs.callout` | `tone` (`info`, `tip`, `warning`, `danger`), `text` | a tinted box with its icon and label ("Note", "Tip", "Warning", "Danger") in the reader's language |
| `docs.steps` | `steps`: 1–30 of `title`, `text` | a numbered list |
| `docs.tabs` | `title` (optional), `tabs`: 1–8 of `label`, `text` | a row of tabs over one panel |
| `docs.cards` | `cards`: 1–12 of `title`, `text`, `icon`, `href` | a grid, three across, one on a phone; a card with `href` is a link |
| `docs.accordion` | `items`: 1–30 of `title`, `text`, `open` | questions that open in place |
| `docs.code_group` | `title` (optional), `files`: 1–8 of `label`, `language`, `code` | code under a tab per file |
| `docs.image` | `uploadId`, `alt`, `caption` | a framed picture with its caption |

- **Text.** Every `text` is publish's safe Markdown (marks, links, lists, fenced code). Titles, labels, captions and code are plain text. Everything is escaped; links keep only paths here, fragments and `http`/`https` targets (`safeHref`), and a card's `href` that isn't one is refused on save.
- **No script.** Tabs and code groups switch with radio buttons and their labels (arrow keys move between them), in a radio group named by the block's `title`, else "Tabs" or "Code group" in the reader's language; the accordion is `<details>`. Without styles every panel shows in order.
- **Code** is shown as written, escaped, with no highlighting. A file's `language` is kept on its `<pre>` as `data-language`.
- **Look.** The sheet (`DOCS_CSS`) uses the theme's tokens and logical properties only, so light, dark and right to left follow the theme. Every docs renderer carries it, and publish puts it in the page's head once.
- **Later versions** of a block add an upgrade from the version before, kept forever, as publish's blocks do.

## Navigation (`src/nav/`)

Docs builds the `docs` menu itself, from live docs, with no setup; publish's docs layout draws it (P2).

- **Tabs** come from paths: a section is a first segment under `/docs` with docs below it (`/docs/api/…`); its tab is labelled by the doc at `/docs/api`, else the segment, and leads there, else to its first doc. Every other doc, the docs home among them, is in the home tab, labelled by the home doc's title, else "Docs" (`docs.nav.home`). The home tab comes first; sections follow their first doc.
- **The sidebar** is the open tab's docs: sorted by `order` (none last), then title; a group sits where its first doc does, a doc with no group is a loose link there. This page is marked `aria-current`. On a phone it folds into a `<details>`, as "On this page" does (levels 2 and 3, with the headings' anchors).
- **Previous and next** follow the sidebar's order within the tab.
- **Other languages.** A reader sees their language's docs and the default language's ones they lack, at their language's path and marked with `lang` (and `dir`), as the page shown in place is. Docs sharing a source are one doc, whichever language wrote the original. Such a doc sits in its group's name in their language, as a translated doc of the same group calls it, else its own name, marked with its language.
- **Only live docs.** Paths resolve as pages do (live versions only); the lists read the docs the sidebar shows, and their live content through `CONTENT_SQL`. A draft, a scheduled doc, a doc taken down and a live doc's newer draft never show. Like the sidebar, the lists hold at most 1,000 docs a language (`MAX_DOCS`, the first by order).
- **Limit:** 1,000 docs a site. Past it, the menu lists the first 1,000 by order and the server logs a warning once.
- **Its menu wins.** A `docs` menu an owner stored (CT13) is replaced by the generated one.
- **Fresh pages.** A docs page in any language carries its kind's tag in the default language too (publish's `pageTags`), so publishing, unpublishing, rolling back, moving or renaming a default-language doc clears every language's docs pages at once.

## Search (`src/search/`)

Ctrl K over published docs, as P2 draws it. No search service: Postgres full-text search.

- **What it reads:** the docs the reader's sidebar shows (their language's, and the default language's ones they lack), live versions only, through content's `CONTENT_SQL`. A draft, a scheduled doc, a doc taken down and a live doc's newer draft never match. Title, summary and the text of every block (paragraphs, headings, and any setting named `text`, `title`, `label`, `caption`, `alt` or `code`) are searched with the doc's language's dictionary (`searchConfig`; `simple` where Postgres has none), title first. No index: the text is read at query time over at most 1,000 docs.
- **`GET /docs/search.json?q=…&locale=…`** answers `{ locale, summary, results }`, at most 10 results, each with its `title` and `snippet` as parts (`{ text, match? }`, never HTML), its `path` in the reader's language, its `locale`, its `section` (the tab it sits in) and its `group`. The query is cut to 100 characters; a language the product doesn't serve reads as the default one.
- **`/docs/search?q=…`** (and `/es/docs/search` in each other language) is the results page in the docs frame, a plain GET form: it works without JavaScript. The frame's search box sends its query there.
- **The dialog** is one first-party script, `/docs/search.js`, loaded with `defer` on pages with the search box (`script-src 'self'`, no library, no inline script); its words and endpoint are `data-*` on its tag. Ctrl K, Cmd K, `/` outside a text field, or a click or Enter in the box opens it: a modal `role="dialog"`, focus kept inside, the arrows move through the results, Enter opens one, Esc or a click outside closes it and gives focus back. Results are built as text nodes and `<mark>` elements.
- **Kept:** never. Answers are `no-store` and `noindex` (the results page also has `noindex` in its head and no canonical link), so a doc taken down leaves them at once; the script is kept 5 minutes.
- **Cost and limits:** a search reads every live doc's text at query time, about 1 s at 1,000 docs (a cached page takes a few ms). So each address may ask 30 times a minute across the three paths (a fixed window in the product's Redis, by the address the server trusts), then gets 429 with `Retry-After` and a message in its language; and each process runs 4 searches at once, then answers 503 with `Retry-After: 2`. The results page reads the live docs once for its menu and its search. A stored `tsvector` kept by content is the later improvement.
- **The query** drops control characters and is cut to 100 characters. Titles and summaries are plain text, shown as written; the body's Markdown marks are left out of snippets.
- **Reserved paths:** a doc can't be published at `/docs/search`, `/docs/search.json` or `/docs/search.js` (a check before publish, `docs.search.pathTaken`).

## Markdown and `llms.txt` (`src/llms/`)

Each live doc is also Markdown, for people pasting it into a chat and for AI tools.

- **`/docs/<path>.md`** (the docs home at `/docs.md`; `/es/docs/<path>.md` in each other language) answers the live doc at that path as `text/markdown`, through the page door (which allows that type only at a path ending in `.md`), with `noindex`. A path not written as stored, or a moved doc's old path, is a permanent redirect to its `.md`; a path with no live doc is a short 404 in the reader's language, never kept. A language without the doc gets the default language's in place, as its page and the sidebar do (`content-language` says which).
- **The form.** The title as `#`, the summary, then each block: a paragraph's text as written; a heading at its level; a callout as a blockquote led by its kind ("**Tip**") in the doc's language; steps a numbered list; tabs and an accordion a heading per tab or question, one level below the last heading; a code group each file's label and a fenced block with its language; cards a list of links (`- [title](href): text`); an image `![alt](absolute /media/... URL)`, with its caption in italics, left out while it has no public URL. A block the release lacks, or at a version this doesn't write, is left out, as the page leaves it out.
- **Escaping.** Titles, labels, captions, alt text and summaries are plain text: Markdown's marks in them are escaped and their line breaks folded; where one starts a line (a summary, a code file's label), what would start a list, a setext heading or a rule is escaped too (`1\. First`, `\---`), while a heading keeps `# 1. Install` as written. A `text` is the doc's own Markdown, shown as its page shows it: raw HTML (a tag, a comment) as text (`\<script>`, with the limits below), an image as a link (the page draws none), a link whose target the page drops (`javascript:`, `data:`) as its words; code spans and fenced blocks are kept as written, and a fence left open is closed at its end, so it can't swallow the rest of the document. Code is fenced with more backticks than its longest run (at least three). A link target is percent-encoded where a space or bracket would end it.
- **Script schemes.** In a `text` outside code, entities are decoded first (numeric, `&colon;`; `&Tab;` and `&NewLine;` dropped), then a `javascript:`, `vbscript:` or `data:` scheme anywhere, in any case, becomes a code span (`` `javascript:` ``): shown as text, and no longer a scheme as a link target, in parentheses or a reference definition. A backslash before the colon would not do, since a link target unescapes it.
- **Limits of the escaping** (accepted by the host): it is a guard for viewers that render raw HTML, not a CommonMark parser, so (1) fence detection is simpler than CommonMark's, and crafted paragraph text can open an HTML comment in a non-sanitizing viewer of `llms-full.txt`; (2) dropping a link whose target the page drops covers plain `[x](scheme:…)` targets only, not parentheses in the target, entities or reference definitions (the scheme guard above covers script and data schemes in those forms). Both need text a writer wrote and an editor published.
- **`/llms.txt`** is the site's name, a line saying what the file is, then a `##` heading per docs tab and a `###` per sidebar group, each live doc as `- [title](absolute .md URL): summary`. A tab's loose docs come first, then its groups, each doc in its sidebar place. It lists what a reader of the default language sees; **`/es/llms.txt`** (each other language under its prefix) lists what that language's reader sees: their docs, and the default language's ones they lack, at their `.md` paths.
- **`/llms-full.txt`** (and `/es/llms-full.txt`) holds the same heading, then every live doc's Markdown in `llms.txt`'s order, each after a `---` line and its `.md` URL, at most **5 MB** of UTF-8 (`MAX_FULL_BYTES`): the first doc that would pass the cap and the rest are left out, and a last line says how many, pointing to `llms.txt`.
- **Kept like pages.** The three answers are kept in publish's page cache (`llms:<locale>:…`) under the docs kind's tag in the reader's language and the default one, so publishing, unpublishing, rolling back, moving or deleting any doc clears them at once. `llms.txt` and `llms-full.txt` are built once for concurrent misses, and only that build keeps its answer, with the cache's stamp read inside it (as the sitemap does), so a reader who joined a build after a change can't keep the older list. Building `llms-full.txt` reads every live doc's body in one query, about as much as search reads.
- **Only live docs.** Paths resolve as pages do (live versions only); the lists read the docs the sidebar shows, and their live content through `CONTENT_SQL`. A draft, a scheduled doc, a doc taken down and a live doc's newer draft never show.

## The copy-page menu (P2)

Beside a live doc's title, as P2 draws it: "Copy page" and a menu with "Copy as Markdown" and "View as Markdown". Publish's docs layout draws what a source answers to `pageTools` (never on a preview); docs answers it for its own kind.

- **Without JavaScript** the button is a link to the page's `.md` and the menu a `<details>` list of links.
- **With docs' script** (served in `/docs/search.js`, after the Ctrl K dialog's; no inline script), "Copy" puts the `.md` on the clipboard: where the browser has `ClipboardItem` (Safari and iOS need the write to start inside the click), one item whose text is the fetch still running; else the fetch, then `writeText`. It says "Copied" in the button and to screen readers for two seconds; a refusal shows a short "Couldn't copy" under the button for five, leaving its label. Focus goes back to the button. A click with a modifier key, or without a clipboard, opens the `.md`. Esc or a click outside closes the menu. Its words are `data-*` on the menu, in the reader's language; its styles come with search's.
- **"Open in an AI chat"** opens the one chat the owner sets up and is hidden until one is set (P2's answer). Nothing sets one yet, so it isn't drawn.
- **On a phone** the button sits under the summary and its menu opens from the start edge.

## Docs tools for the MCP server (`src/mcp/`)

Two reads, offered to the product's MCP server and its API: **`docs_search`** (`GET /v1/admin/ext/docs/search?q=&locale=`) and **`docs_read_doc`** (`GET /v1/admin/ext/docs/doc?path=&locale=`).

- **Who.** The product's MCP server serves signed-in MCP clients acting for an operator, so these are staff reads, for content's roles (writer, editor, Owner); another operator and a member are refused. A public, signed-out docs MCP (the plan's `/docs/mcp`) needs a kernel door, POST on public pages, which extensions don't have: a later BuffCore change.
- **`docs_search`** is CT24's search for a reader of `locale` (the default one when not given or not served): at most 10 docs, each with its `title`, `path` (with the language's prefix), `locale`, `section`, `group` and `snippet` as plain text.
- **`docs_read_doc`** answers a doc path (`/docs/install`, `.md` allowed) in `locale`, or a path a search answers (`/es/docs/install`) in its prefix's language, as its `.md` page gives it: `{ path, locale, title, markdown }`, the language being the doc's own (the default one where the asked language lacks it). A moved doc's old path leads to its new one (three moves at most); a path outside `/docs` or with no live doc is not found.
- **Limits:** both tools share search's, counted per caller: 30 asks a minute across the two, then 429 `rate_limited` ("Too many requests"); 4 at once in a process, then 503 `busy`; each refusal's `details.retryAfter` says how many seconds to wait.
- **Published text only:** both read live versions, as the public pages do.

## Later

The code group's copy button.
