# @buffcore/blog

An extension (docs/EXTENSIONS.md): a blog, built on `@buffcore/publish`. A product adds it with publish; it holds no tables of its own and calls no outside host (`hosts: []`). It declares `reads: ['contact']`: an author's name (a person's, marked contact) shows on public pages.

- **Install:** grant both, publish with its media kind: `extensions: { publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] }, blog: { package: '@buffcore/blog', reads: ['contact'], hosts: [] } }`.

## The post kind (`src/kind.ts`)

- A post is a publish record of kind `blog.post`, in the post layout, at a path under `/blog` (`/blog/faster-sync`). Each of the product's other languages has its own prefix (`/es/blog/…`); a post with no translation shows the default language's in place, as publish does. Its title and summary are the record's own.
- **Fields,** each optional:
  - `cover`: an upload's ID, shown at the top and used as the share picture; without one, the page draws one of three covers from the theme, picked by the post's path.
  - `topics`: up to 8 names ("Release notes"), each letters (with their marks) and digits of any script, words joined by one space or dash, at most 40 characters. A topic's slug is made in one place, in JavaScript (`topicSlug`): the name composed (NFC), lowercased the same way in every language, spaces as dashes (`release-notes`, `i̇stanbul`, `σοφος`); two names with one slug are refused. **Topics need no table:** a topic is the posts that name it; its page finds the names whose slug matches and lists the posts with those exact names, titled by the most used.
  - `author`: a person's user ID. The byline shows their name, read through identity's public `findPeople`, and only while they are an active operator (`activeOperators`): no customer's name can be put on a public page, and a person who left shows no byline and has no author page. An author's address is their name's slug and the first 6 hex of a SHA-256 of their ID (`/blog/authors/lena-okafor-3fa9c2`): stable, without the raw ID or when it was made, resolved among active operators. Any other address (an old name's, a raw ID) is a 404.
- Writing, publishing, scheduling, history and preview are publish's (`publish.create_record`, `publish.schedule_record` and the rest), with publish's roles and dials. The template `blog.post` (`pageTemplates`) starts a post with an opening, a heading and a paragraph.
- A post can't be published at `/blog` itself, or at `/blog/page/…`, `/blog/topics/…` and `/blog/authors/…`, which the blog answers (`blog.errors.pathTaken`, through `publishChecks`).

## Pages (`src/pages.ts`)

Every list reads live versions only, as the docs sidebar does: the reader's language's posts and the default language's posts with no translation in it, shown in place (marked with their `lang`), so every link on a post shown in place answers. A draft, a scheduled post, a post taken down and a live post's newer draft never show. Each is rendered in publish's frame, kept in publish's cache under the post kind's tags in its language and the default one, and cleared when any post of those languages goes live (the schedule's job included), is taken down, rolled back or deleted. A path with nothing to show gets publish's not-found page (404).

| Path | What |
|---|---|
| `/blog`, `/blog/page/<n>` | The index: newest first (by the day a post first went live), 10 a page (`PAGE_SIZE`), up to page 1000 (`MAX_PAGE`; past it a 404 without a query), the newest large on the first page, the topics as links, the feed's link at the top and the foot; newer and older pages as links with chevrons (on a phone, the chevrons alone, 44 px, named for screen readers). |
| `/blog/topics/<slug>[/page/<n>]` | A topic's posts. A slug not written as `topicSlug` writes it (capitals, a decomposed letter) redirects there; a slug no post's topic has is a 404. |
| `/blog/authors/<name>-<tag>[/page/<n>]` | An author's posts, with their name and count. |
| `/blog/<path>` | A post: "All posts", title, summary, byline (the author's page, the date, the reading time at 200 words a minute), cover, body, topics as links, the newer and older posts. Share tags are publish's (an article, the cover as picture), with the author's name in its structured data. Dates follow one rule everywhere: published (`article:published_time`, `datePublished`, the feed's `pubDate`, lists) is when the post first went live; modified (`article:modified_time`, `dateModified`) its latest publish. |
| `/blog/rss.xml` | RSS 2.0 of the newest 20 live posts (`FEED_SIZE`): absolute links, every text escaped, `application/rss+xml`, with `atom:link` to itself and each post's topics as categories. |

- **Look.** P4's blog index, author page and post (`content-p4-blog*`, `content-p4-post*`): the frame's classes (`pp-*`) and the blog's sheet (`BLOG_CSS`), the theme's tokens and logical properties only, so light, dark and right to left follow the theme. Nothing needs JavaScript.
- **The head.** Each blog page's head holds the sheet, the feed's link and, for a post, its share tags, given to `renderFramed` as its `head` (`src/frame.ts`).
- **For a "latest posts" section** (the site's `latest` block): `latestPosts(ctx, locale, limit)` gives the newest posts a reader sees (path, locale, title, summary, date, modified, topics, cover, and the author's name: null unless an active operator wrote it, never the ID). `topicsIn` is public too.

## Limits

- **Naming an author:** anyone who can write a draft (an MCP client at Draft too) can name any active operator as a post's author; the name shows once the post is published by someone who may.
- **An Owner with no name** shows their email's local part as their name (identity's rule): set a name before writing.
- **Reserved paths when scheduling:** publish runs its checks (`publishChecks`, the blog's reserved paths among them) when a record is published now, not when it is scheduled; a post scheduled at a reserved path is refused when its time comes (the job logs it and the post stays a draft).
- **List cost grows with posts:** each list and the feed read every live post of its languages (without bodies) to order and count them, and a topic page reads every topic name first; fine for hundreds of posts, not for very many.
- **An author's name** changed or removed shows on kept pages until they are rendered again (at most 10 minutes, `PAGE_SECONDS`).
- **The editor's preview** of a post is publish's (`previewRecord`), in its own post layout, not the blog's.
- **No intro or author bio:** the index's title is "Blog" in the reader's language, and an author page shows the name and count; P4's intro and an author's role and bio wait for somewhere to keep them.
