# What needs a prototype, and the export

**What needs a prototype.** Every screen the product writes itself, in its app or its admin console (an extension in the product's own `packages/` included), and any change of look; the screens that come with BuffCore (sign-in, sign-up, the account, settings) or with an installed extension (`@buffcore/payments`' billing, the waitlist) are already approved and wear the product's theme, so make no scenes for them and wait for no approval of them (to see one in the product's theme, list its exported view in the surface's `src/prototype/views.ts` and give it a scene).

**For people and programs outside the development server:** `pnpm ape prototype export [<commit>]`, with that commit checked out, writes its prototype as static files that run from any plain file server. `--json` on `snapshot` and `data` gives a stable result and exit codes (AI_NATIVE.md).
