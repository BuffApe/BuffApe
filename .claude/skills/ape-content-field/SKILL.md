---
name: ape-content-field
description: "Content fields: add a field to a record kind you don't own, checked on save and read by the API, export and pages. Use when content needs one more value, such as a reading time."
---

# Add a field to a content kind

A record kind (`docs.doc`, `blog.post`, `site.page`, or one the product declares) holds its values under `fields`. Add one from the product's own code; never edit the piece's package. `@buffcore/publish`'s README is the guide.

1. **Pick the module** that owns the field: a module of your product (the `ape-add-module` skill), in `apps/api/src/modules/<key>/`.
2. **Declare it** in that module's `contributes`, with `recordFields` from `@buffcore/publish` and a Zod schema. Key the entry `<key>.<field>`. Name the kind in full, as its piece exports it: `DOC_KIND` (`docs.doc`) from `@buffcore/docs`; `POST_KIND` from `@buffcore/blog`; `PAGE_KIND` from `@buffcore/site`; or your own kind's. The field must be optional or have a default, so it never breaks a live record: the start refuses one that isn't, one for a kind no package declares, and a name the kind already has.
3. **Use it.** Saves through any door (the console, the API, MCP, an import) check it; a wrong value is refused with its field path. Export writes it in the front matter and import reads it back. The editor's form and `get_record` show it under `fields`.
4. **Show it on the public page,** if readers should see it: add a part that reads `record.fields` (the `ape-site-tool` skill).
5. **Test it** on the product: save a record with the field, one with a wrong value (refused), and read it back.

## Example: a reading time on docs

```ts
// apps/api/src/modules/extras/fields.ts
import { DOC_KIND } from '@buffcore/docs';
import { recordFields } from '@buffcore/publish';
import { z } from 'zod';

export const readingTime = recordFields.add({
  'extras.reading_time': {
    kind: DOC_KIND,
    fields: { reading_time: z.number().int().min(1).max(600).optional() },
  },
});
// manifest.ts: defineModule({ key: 'extras', …, contributes: [readingTime] })
```

A doc saved with `fields: { reading_time: 4 }` keeps it; `'x'` is refused (`validation_failed`); other kinds don't get the field.

## Done when

- A record saved with the field keeps it, and a wrong value is refused.
- The export of that kind carries it.
- `pnpm check` passes, with no change inside `@buffcore/publish` or a piece.
