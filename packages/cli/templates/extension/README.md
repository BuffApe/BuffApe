# {{name}}

`packages/{{key}}` is the extension; this repository is its first sample product.
It grants `content` for item titles, with no outside hosts. The Owner creates and
reads items; its low-risk create action also runs for a machine under its default rule.
Account export and deletion include its items.

Run `pnpm bootstrap`, then `pnpm dev`. The product's prototype shows both
`{{Key}}View` exports in its theme. Get the prototype approved before wiring
screens and actions (the `ape-add-extension` skill).

`pnpm --filter {{key}}-extension test` runs its own small product and its views;
the tests include the first migration's up → down → up round-trip.
