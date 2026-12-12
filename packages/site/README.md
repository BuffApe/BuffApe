# @buffcore/site

An extension (docs/EXTENSIONS.md): a product's own pages, "Pages" in the console. It builds on `@buffcore/publish`: a page is a record of the `site.page` kind, with its versions, drafts, publishing, history and roll back from content and publish. It holds nobody's data and calls no outside host (`reads: []`, `hosts: []`), and has no tables of its own.

- **Install:** `ape add @buffcore/site` (it needs `publish`). It also writes `root: 'site'` in `buffcore.config.ts`: the site answers the product's root, and the admin console opens at `/app` instead of `/` (its other paths stay). `ape remove site` takes the setting out, and the console opens at `/` again. Run `ape server setup` again after either, so the Caddyfile follows.
- **Its parts:** the page kind, eight site sections, four templates, a campaign page's top bar and its dates. The console's words come from `@buffcore/site/admin`; pages are edited in publish's Content screens.

## The page kind (`src/kind/`)

- **`site.page`**, drawn in the site layout and listed in the sitemap. It has no path prefix: the home is the page at `/`, and any other free path (`/pricing`, `/about`) is a page's.
- **One field, `menu`** (`shown` or `hidden`, default `shown`): a template setting the frame reads. A campaign page hides the top menu.
- **Where a page may go live** (`path.ts`, a check before publish): never at a reserved path (`/v1`, `/sitemap.xml`, `/media`…), under a first part the product uses (`/admin`, `/settings`, `/app`…), under another kind's prefix (`/docs/…`), at a page another package declares (`/docs/search`), or under a language's prefix (`/es`, `/pt-br/…`, any case). Publishing there is refused with `site.errors.pathTaken`; a draft may sit there.

## Site sections (`src/blocks/`)

Hero, features, steps, quote, FAQ, cards, band and plans (P4), each `site.<name>` at version 1, under "Page sections" in the editor's picker.

- **Settings** are strict Zod schemas. Plain settings (a title, a button's words and link, a picture) are at the top level, so the editor's generic form draws a field for each; lists (features, steps, questions, cards, plans) are JSON fields until a section gets its own editor view.
- **Rendering:** every value is escaped; a link is a path on the site, a fragment or an `http`/`https` address, refused otherwise on save and dropped if one reaches a renderer. An FAQ answer is publish's safe Markdown. Pictures (the hero's, a card's) are uploads from the media library, shown at publish's public URL (`mediaUrl`); while one has no URL the section draws without it.
- **Styles** use the theme's tokens and logical properties only, so light, dark and right to left follow. A page of sections is drawn edge to edge in publish's page layout; core blocks between sections (a heading and paragraphs) sit in the reading column. A page that starts with a hero takes the hero as its title, and the record's title isn't drawn again (`:has()`; a browser without it shows both).
- **The hero** is the page's `h1` when it opens the page, else an `h2`.
- **Plain blocks between sections** (a heading and paragraphs) form their own band in the reading column: a space-4 gap between them and a section's spacing from the sections around them (P4's "Our story").
- **Plans:** up to four, the popular one marked, prices in the reader's language and the plans' currency (cents when given: `$9.99`; none on a whole price), and an optional comparison. No monthly/yearly switch: pages run without JavaScript.

## Templates (`src/templates/`)

`site.home`, `site.landing`, `site.about` and `site.pricing` through publish's `pageTemplates`, each with P4's sample content. The landing sets `menu: hidden`; about's "Our story" is plain heading and paragraph blocks. `createFromTemplate` writes an ordinary draft; nothing is public until it publishes.

## The campaign bar (`src/frame/`)

A part at the top bar's end (publish's `frameParts`, site layout only): on a page whose `menu` is `hidden` it marks the bar, whose menu the site sheet hides, and shows the page's first hero's main button there on a wide screen.

## Campaign dates (`src/campaigns/`)

- **Fields** on every page, all optional: `campaignStart` and `campaignEnd` (a date and time with its zone, `2027-01-31T23:59:00-05:00`, stored in UTC) and `afterEnd` (a path on this site in the page's language, `/pricing`, or a record's ID). Another host, `//`, a reserved path or anything else is refused on save. They are kept per language: each translation has its own dates and target. The editor will draw them once it shows a kind's fields; until then they are set through the API, MCP or import.
- **Before the start** (publish's `pageGates`): a page may go live at any time, and scheduling works whenever it is set; until its start, its path answers not found, and the sitemap and menus leave it out. Its status reads published.
- **Refused on publish:** an end not after the start (`site.errors.campaignDates`), and `afterEnd` naming the page itself (`site.errors.campaignLoop`).
- **After the end:** the page's path, in every language, answers a temporary redirect (302, since the campaign may come back) to `afterEnd`, or not found without one; the sitemap and menus leave it out. The redirect goes only where a request for the target would show a page (in the reader's language, or the default language's shown in place): a draft, a page taken down or not yet started, another ended campaign (so no loop) or the page itself give not found, and nothing about the target is revealed. A path target that later moves gives not found; a record's ID follows its moves.
- **The cache:** a job at the start and one at the end (`site.campaign_changed`, queued when the page goes live or is rolled back) clear every kept page: the page, the sitemap, and menus on other pages. A kept page is kept no longer than its end, and the sitemap no longer than the soonest start or end among gated pages, so a missed job can't serve a stale one. Accepted: a browser or a cache in front may keep the page for up to about six minutes after a boundary (`max-age=60`, `stale-while-revalidate=300`), as after a take down.
- **What reads the dates:** the page's path, the sitemap, the cache, menus, content's published read (`GET /v1/content/site.page/:key` is 404 outside the dates) and its pictures at `/media/<id>` (404 when no page shown now uses them). Lists in docs and the blog, search, `llms.txt` and RSS don't; only site pages have dates, and none of those lists them. A writer's export marks the page `published` whatever its dates.

## Serving

The site declares the page door's root and fallback (`pages: [/, /*]`): `/` and every path nothing else answers (no API route, no console path, no other package's page) go to publish's resolver and renderer (`answerPath`, through its cache), with redirects and share tags. A live page answers at its path in each language (`/about`, `/es/about`); a path with no live page gets publish's not-found page in the site's frame, `404` and `no-store`, never kept. Only GET and HEAD; anything else there is the server's not found, as before.

- **Production:** the Caddyfile `ape server setup` writes sends the console's own paths (`/app`, its screens, its files, the product's own admin screens, the files in its `public/` folder) to the console, whatever their case, and everything else to the API. `ape deploy` refuses, before changing anything, when the server's Caddyfile names other console paths than the admin has now (a screen added or removed, `site` added or removed): run `ape server setup` again. An approved deploy run on the server (`ape deploy --local`) has no source to compare with and skips this check. A public file whose name holds anything but a-z, 0-9 and `. _ ~ -` is left to the site with a warning (setup, deploy and `ape dev`), and setup warns when a public file takes a language's prefix or a page's first part.
- **Installed before:** a phone or computer that added the console to its home screen before `site` was added opens the site: open the console at `/app` and add it again.
- **Development:** `ape dev` tells the console's development server the same list (`APE_CONSOLE_PATHS`), matched whatever their case as Caddy does; `/`, `/about` and every other path at the console's address reach the API, and the console opens at `/app`.

## Limits of release 1

- **Pictures in templates:** a template can't carry an upload, so the home's and the landing's heroes start centered and the cards start without pictures until the owner adds them.
- **P4's "Start free" in the top bar** needs a place for it in the frame; it comes later.
- **List settings** (features, steps, questions, cards, plans) are the editor's JSON field until the editor gets a view for them.
- **The site sheet** is on every page of the product, since publish puts every renderer's CSS on every page.
- **Paths are checked at publish only:** not again when a language or a kind with a prefix is added later, nor when a set is rolled back.
- **The console's paths win:** a product's own admin screen added later (`/reports`) takes that path from a live page there, after `ape server setup` runs again; in development the server's own paths (`/src`, `/node_modules`, `/prototype`) do too.
- **A kind whose package declares no pages** (a prefix nobody serves) is answered by the site's fallback through the same resolver.
