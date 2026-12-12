---
name: ape-site-tool
description: "Site tools: markup at a place in the public pages' frame, such as an analytics script behind the visitor's consent. Use when connecting an outside tool to the public pages."
---

# Add a tool to the public pages

The frame around every public page has named places a product fills from its code: `head`, `top_bar_end`, `before_body`, `after_body`, `sidebar_end` and `footer`. `@buffcore/publish`'s README is the guide.

1. **Pick the module:** a module of your product (the `ape-add-module` skill), in `apps/api/src/modules/<key>/`.
2. **Add a part** with `frameParts` from `@buffcore/publish`, keyed `<key>.<name>`: `place`, optionally `layouts` (`docs`, `blog`, `site`; every layout when left out), `settings`, and `render(page, settings)`, which returns `html` from `@buffcore/publish` or null. `page` holds `locale`, `t`, `layout` and `record` (its title, path and fields; null on the not-found page).
3. **Content stays text.** `html` escapes every value, so a title or a field reaches the page only as text. Never pass content to `trusted`.
4. **Behind consent.** A part that loads anything (a `script`, an `iframe`, an `img`, media), in any place, names the consent purpose it waits for: `consent: 'analytics'`. The start refuses a part whose code writes one without it, and the frame leaves out such markup without it. A part with a purpose is sent inert, inside `<template data-consent="analytics">`: nothing in it runs or loads until a consent banner moves it into the page once the visitor agrees.
5. **The head without consent** takes only `meta` and `link` tags (a site verification, a preload); anything else there without a purpose is left out.
6. **The security policy stays.** Pages run scripts only from the site itself, and no part changes that: serve the tool's script from the product's own web build (`/tools/stats.js`), not from another host.
7. **Test it:** read a page and find the part at its place, inside its `<template>` when it waits for consent.

## Example: analytics in the head, a site verification, and the reading time under a doc

```ts
// apps/api/src/modules/extras/site-tools.ts
import { frameParts, html } from '@buffcore/publish';

export const siteTools = frameParts.add({
  'extras.analytics': {
    place: 'head',
    consent: 'analytics',
    settings: { site: 'example' },
    render: (_page, settings) =>
      html`<script src="/tools/stats.js" data-site="${settings.site}" defer></script>`,
  },
  'extras.verification': {
    place: 'head',
    render: () => html`<meta name="site-verification" content="example-token">`,
  },
  'extras.reading_time': {
    place: 'after_body',
    layouts: ['docs'],
    render: ({ record, t }) => {
      const minutes = record?.fields.reading_time;
      return typeof minutes === 'number'
        ? html`<p class="pp-muted">${t('extras.readingTime', { minutes })}</p>`
        : null;
    },
  },
});
// manifest.ts: contributes: [siteTools], with 'extras.readingTime' in the catalog
```

## Done when

- The page shows the part at its place; a part with `consent` is inside its `<template>`, and the verification tag is in the head as it is.
- `pnpm check` passes, with no change inside `@buffcore/publish` or a piece.
