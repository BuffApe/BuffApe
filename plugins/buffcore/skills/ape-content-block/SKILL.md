---
name: ape-content-block
description: "Content blocks: a versioned block (settings, renderer, styles, strings) and a new version with its upgrade. Use when adding a block, or changing a block's settings."
---

# Add a block, or a new version of one

A block is code: its type, its version, a Zod schema for its settings, and an upgrade from each older version. Saved records hold `{ type, version, settings }`; a record is upgraded when it is read or saved, never in bulk, and the deploy check refuses a release that would break one. `@buffcore/publish`'s README is the guide.

1. **Pick the module:** a module of your product (the `ape-add-module` skill), in `apps/api/src/modules/<key>/`. The type starts with its key: `<key>.<name>`.
2. **Define it** with `addBlocks` from `@buffcore/publish`: `type`, `version` (from 1) and `settings`. Settings are short values, never HTML; rich text is Markdown in a setting.
3. **Draw it** with `blockRenderers` from `@buffcore/publish`: `render(settings, { locale, t })` returns `html` from `@buffcore/publish` (every value escaped); `css` uses theme tokens only: the custom properties `toCss(theme)` from `@buffcore/tokens` writes for the product's `design/theme.ts` (`--space-4`, `--font-size-body-lg`, `--border-width-selected`, `--brand-solid`, …). A misnamed one draws nothing and nothing refuses it: step 6 checks them. Put its words in the module's catalog, in every language the product has.
4. **Allow it** where it is used: add its type to a kind's `blocks` (the `ape-content-kind` skill), or leave `blocks` out to allow every block.
5. **Changing settings later** (a rename, a new required value): raise `version`, write the new schema, and add `upgrades[old]`, a pure function from the old settings to the new. Keep every upgrade forever, like a migration. Move the renderer to the new version.
6. **Test it:** save a record with the old version (it is stored at the new one), render its page, check its tokens (`expect(unknownTokens(t.app, toCss(theme))).toEqual({})`, with `unknownTokens` from `@buffcore/publish`), and run `pnpm ape publish check` against the development database before deploying.

## Example: "Before and after", version 2 renames its settings

```ts
// apps/api/src/modules/extras/before-after.ts
import { addBlocks, blockRenderers, html } from '@buffcore/publish';
import { z } from 'zod';

const settings = z.object({ before: z.string().max(500), after: z.string().max(500) });

export const beforeAfter = [
  addBlocks({
    type: 'extras.before_after',
    version: 2,
    settings,
    upgrades: {
      1: (old) => {
        const { left, right, ...rest } = old as { left: string; right: string };
        return { ...rest, before: left, after: right };
      },
    },
  }),
  blockRenderers.add({
    'extras.before_after': {
      type: 'extras.before_after',
      version: 2,
      render: (s: z.infer<typeof settings>, { t }) =>
        html`<div class="ex-ba"><p><strong>${t('extras.before')}</strong> ${s.before}</p><p><strong>${t('extras.after')}</strong> ${s.after}</p></div>`,
      css: '.ex-ba{display:grid;grid-template-columns:1fr 1fr;gap:var(--space-4)}',
    },
  }),
];
```

A body saved as `{ type: 'extras.before_after', version: 1, settings: { left: 'Slow', right: 'Fast' } }` is stored at version 2 as `{ before: 'Slow', after: 'Fast' }`.

## Done when

- A record with the old version saves at the new one and renders.
- `pnpm ape publish check` passes; `pnpm check` passes, with no change inside a piece's package.
