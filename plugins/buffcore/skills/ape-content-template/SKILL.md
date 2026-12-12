---
name: ape-content-template
description: "Page templates: a named start for a record of one kind, with its fields and blocks. Use when writers keep building the same kind of page from scratch."
---

# Add a page template

A template is code: a kind, a label, and the fields and blocks a new draft starts with. A record made from it is an ordinary draft, checked like any save (fields, allowed blocks, block upgrades), and nothing is public until it publishes. `@buffcore/publish`'s README is the guide.

1. **Pick the module:** a module of your product (the `ape-add-module` skill), in `apps/api/src/modules/<key>/`.
2. **Declare it** in `contributes` with `pageTemplates` from `@buffcore/publish`, keyed `<key>.<name>`: `kind`, `label` (a key in the module's catalog, in every language the product has), and optionally `summary`, `fields` and `body`. Every block in `body` is one the release defines and the kind allows; one at an older version is upgraded when the draft is saved.
3. **Offer it.** `templatesFor(app, kind)` from `@buffcore/publish` gives a kind's templates as `[key, template]` pairs; `createFromTemplate(ctx, key, { locale, title, path })` from `@buffcore/publish` saves the draft. It checks no role and parses nothing: call it from a route that follows `publish.create_record`'s rule (its `roles`, `mcp` and `action` from `CONTENT_ACTIONS.create_record` in `@buffcore/contracts/content`: writers and up, and a machine meets the same dial), with its input parsed by the route's schema (the `ape-add-route` skill), never from a door anyone can reach.
4. **Test it:** make a draft from the template, publish it, and read its page.

## Example: a case study's start

```ts
// apps/api/src/modules/extras/templates.ts
import { pageTemplates } from '@buffcore/publish';

export const caseStudyTemplate = pageTemplates.add({
  'extras.case_study': {
    kind: 'case_study',
    label: 'extras.templates.caseStudy',
    summary: 'What changed, in one line.',
    fields: { client: 'Example Co.' },
    body: [
      { type: 'heading', version: 1, settings: { level: 2, text: 'The problem' } },
      { type: 'paragraph', version: 1, settings: { text: 'What was hard before.' } },
      { type: 'extras.before_after', version: 2, settings: { before: 'Hours', after: 'Minutes' } },
    ],
  },
});
```

Offered behind a route with `publish.create_record`'s rule, whose roles are the guard:

```ts
// apps/api/src/modules/extras/contract.ts
import { route, zLocale } from '@buffcore/contracts';
import { CONTENT_ACTIONS, RecordContent } from '@buffcore/contracts/content';

const { roles, mcp, action } = CONTENT_ACTIONS.create_record;

export const startCaseStudy = route({
  name: 'start_case_study',
  method: 'POST',
  path: '/v1/admin/extras/case-studies',
  roles,
  mcp,
  action,
  body: z.object({ locale: zLocale, title: RecordContent.shape.title, path: RecordContent.shape.path }),
  response: z.object({ itemId: z.string(), versionId: z.string() }),
  description: 'Start a case study from its template, as a draft.',
});

// apps/api/src/modules/extras/routes.ts (manifest.ts: routes: [startRoute])
export const startRoute = handle(startCaseStudy, async ({ body }, ctx) => {
  const made = await createFromTemplate(ctx, 'extras.case_study', body);
  return { itemId: made.itemId, versionId: made.versionId };
});
```

A writer gets a draft with the template's fields and blocks; a member is refused (403). `templatesFor(app, 'case_study')` gives `[['extras.case_study', { kind, label, … }]]`.

## Done when

- A draft made from the template saves, publishes and renders.
- `pnpm check` passes, with no change inside `@buffcore/publish` or a piece.
