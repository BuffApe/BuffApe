---
name: ape-content-kind
description: "Content kinds: a new kind of record with its path prefix, fields, blocks and layout, and its pages. Use when the product publishes a new kind of page, such as case studies."
---

# Add a content kind

A kind is data on `@buffcore/publish`: declare it in the product's code and it gets drafts, publishing, scheduling, history, the actions behind every door (console, API, MCP), import and export, the deploy check and public pages. `@buffcore/publish`'s README is the guide.

1. **Pick the module** that owns it: a module of your product (the `ape-add-module` skill), in `apps/api/src/modules/<key>/`.
2. **Declare the kind** as a `RecordKindDef` from `@buffcore/contracts/content`:
   - `kind`: lowercase with underscores, its own (no piece uses it);
   - `layout`: `docs`, `blog` or `site`, the frame it renders in;
   - `pathPrefix`: where its records live (`/cases`); every record's path sits under it;
   - `fields`: Zod schemas, each optional or with a default;
   - `blocks` (optional): the block types its records may hold; others are refused;
   - `listed`: whether the sitemap and search list it.
3. **Register it** in the manifest: `contributes: [...recordKind(def)]` and `pages: recordPages([def])`, both from `@buffcore/publish`. The pages answer the prefix and everything under it, in every language the product has.
4. **Give writers a start,** if it helps: a template (the `ape-content-template` skill).
5. **Test it** on the product: create a record, publish it, and read its page.

## Example: case studies under /cases

```ts
// apps/api/src/modules/extras/kind.ts
import type { RecordKindDef } from '@buffcore/contracts/content';
import { recordKind, recordPages } from '@buffcore/publish';
import { z } from 'zod';

export const caseStudy: RecordKindDef = {
  kind: 'case_study',
  layout: 'site',
  pathPrefix: '/cases',
  listed: true,
  fields: { client: z.string().max(120).optional() },
  blocks: ['paragraph', 'heading', 'image', 'extras.before_after'],
};
// manifest.ts: contributes: [...recordKind(caseStudy)], pages: recordPages([caseStudy])
```

A draft at `/cases/acme` is not public; once published, `GET /cases/acme` (and `/es/cases/acme`) answers its page. A path outside `/cases` or a block it doesn't allow is refused.

## Done when

- A record of the kind is created, published, and its page renders at its path.
- `pnpm check` passes, with no change inside `@buffcore/publish` or a piece.
