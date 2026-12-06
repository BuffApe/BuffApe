---
name: ape-design-system
description: "The design system in design/: DESIGN.md with voice and tone, the five directions, theme, components, showcase, design check and diff. Use when choosing or changing the look, or adding a component."
---

# The design system

A product's look and words live in one folder, `design/`, at its root (THEMING_AND_UI.md, "The design system"; PROCESS.md, stage 3). Screens draw only with it, so a change of look is a change there, seen in every scene. In BuffCore's repository, the playground's `apps/playground/design/` is the example.

**Choosing a look with a person happens in the studio's Brand step** (`ape ui`). Without the studio, you set the design system up by hand, as below; the format and the checks are the same.

## The format

| File | Holds |
|---|---|
| `design/DESIGN.md` | The contract: direction; **voice, tone and character**; visual theme; color roles; typography; components; layout and density; motion; depth; do's and don'ts; the agent guide |
| `design/screens.md` | Optional: what one screen needs beyond the contract and its view (its layout, its states, a measurement the view alone doesn't explain), one `## <screen>` section each, read by heading |
| `design/manifest.json` | Its identity and provenance: `schemaVersion` (`buffcore-design-system/v1`), `id` (the product's name), `name`, `source`, and the declared `DESIGN.md` and `theme.ts` |
| `design/theme.ts` | The product's `theme`: a starter theme (`themes.clear`, `themes.warm` or `themes.bold`, the Brand step's three; `themes.neutral` and `themes.soft` stay) or one made with `extendTheme`. The app, the console and the prototype take it from here |
| `design/components/` | The product's own components, one per file, named as the file (`Card.tsx` exports `Card`), built from BuffCore's and reading only tokens |
| `design/showcase.ts` | `showcase`: one scene per component, its view (`<Name>Showcase`) showing every state side by side; `prototype/scenes.ts` adds them to its scenes |

**DESIGN.md stays a contract.** It holds the rules every screen follows, not specs for one screen: `Components` says what each component is for and how it behaves, never where it sits on a given screen or its pixel sizes there. A screen's detail lives in its view and scene; when words are still needed, they go in `design/screens.md` under that screen's `## ` heading, so agents read only the screen they change. `ape design check` warns, without failing, when DESIGN.md passes about 40 KB or one of its sections about 15 KB.

Done when each file in the table that the product needs exists and `pnpm ape design check` passes.

## Reference study

Before choosing a direction, study about 10 to 25 real products, politely and privately, and write `design/references.md` from the pictures: the steps and rules are in `references/reference-study.md`. If the person already gave a brand or a study, read that instead. Learn patterns; copy no brand. Done when `design/references.md` exists and `pnpm ape design check` notes no missing picture.

## Choose a direction

Five original starting directions are in `references/directions/`: **Clear and calm** (tools and dashboards), **Warm and human** (people and services), **Technical and precise** (developers and operators), **Bold and playful** (creators and consumers), **Editorial and considered** (writing and taste). Each is a short `DESIGN.md` with a voice and a starting palette.

1. Read the brief, the journeys and `design/references.md`. With the person, choose the direction that fits the audience, the jobs and the study, or adjust one, or bring a brand.
2. Put the chosen direction into `design/DESIGN.md`, in the product's own words; put its values into `design/theme.ts` (the brand ramp, fonts, radius) and add the product's details. `manifest.json` names the product.
3. Run `pnpm ape design check`; then the snapshot; then `ape-critique` when the look changes.

The template's `design/DESIGN.md` is Clear and calm. A direction is a starting point, not a straitjacket: the product's own direction wins, written down in the same sections.

Ask the person in rounds, as `ape-plan-change` says under "Questions in rounds": every choice ready to decide, numbered, each with your recommendation.


## Set it up by hand

Without the studio, write the contract and `design/manifest.json`, the theme, each component and its showcase view, in the steps of `references/by-hand.md`. Done when `pnpm ape design check` passes.

## The checks

`pnpm ape design check` reads the screens (each surface's `src/`, leaving out its tests, `i18n/`, `prototype/` and the app's routes in `src/app/`), `design/components/` and the design contract (`DESIGN.md`, `manifest.json`). It fails (exit 1) on:

- **The contract:** no `design/DESIGN.md`, a missing required section (direction; voice; color; type; component; layout; do and don't; agent), a section with no body, or a missing/invalid `design/manifest.json` (schema, the product's `id`, `name`, `source`, the declared `DESIGN.md` and `theme.ts`).

- **A raw color:** a hex color (`#1e59cd`), a color function (`rgb(…)`, `hsl(…)`, `oklch(…)`), or a color style given a word (`color: 'white'`; `transparent`, `currentColor` and `inherit` are fine). Use a color token.
- **A raw font:** `fontFamily` given a string. Use the theme's font.
- **A raw size:** a type, space or shape style given a number other than 0 (`fontSize: 16`, `gap: 4`, `lineHeight: 1.4`, `16 * scale`) or a length in a string (`'8px'`, `'1px solid var(--border-hairline)'`). The styles: `fontSize`, `lineHeight`, `letterSpacing`, every `padding…` and `margin…`, `gap`, `rowGap`, `columnGap`, and every `border…` (radius, width, the shorthands). Widths, heights and positions are layout, not sizes: numbers are fine there.
- **A component from outside the design system:** an element (`<Name …>`) imported from a package other than `@buffcore/ui`, `@buffcore/admin-shell` and `@buffcore/app-shell`. React's own and React Native's layout primitives (`View`, `ScrollView`, `FlatList`, `SectionList`, `Image`, `Pressable`, `ActivityIndicator`, `KeyboardAvoidingView`) and `react-native-svg` are fine; React Native's `Text`, `TextInput`, `Modal` and controls are not. The product's own files (relative imports) are its screens' parts and `design/components/`.
- **A component with no showcase scene:** a file in `design/components/` with no scene in `design/showcase.ts` whose view is `<Name>Showcase`.

Comments are skipped. `--json` gives the problems and the design system's hash: 0 ok, 1 a problem found, 2 could not run. An agent runs it as the `ape mcp` tool `design_check`, and the diff below as `design_diff`.

Draw the small visual inside a 44 px hit area, for example a 24 px icon inside a 44 px button.

`ape design check` gives advisory hints on the tells listed in `THEMING_AND_UI.md` under “The design system”.

Done when `pnpm ape design check` exits 0.

## The critique

When a look changes, run `ape-critique` after the snapshot passes. It scores Look from the screenshots before reading the contract, then reviews the other six dimensions and reports Keep / Fix / Quick wins. Take the fixes back through this skill, the snapshot and the critique.

Done when `design/critique.md` marks no open P0.

## The hash and the diff

- **The hash** is a sha256 over the tokens, resolved in every theme and mode the snapshot checks, and the sources in `design/components/`. `pnpm ape prototype snapshot` writes it into `report.json`, and the tokens and component hashes into `design.json` beside it: commit both.
- **`pnpm ape design diff --against <commit>`** compares the design system now with that commit's (the `design.json` of its newest snapshot): the tokens changed per theme and mode, the component files added, changed or removed, and the scenes they reach. A component reaches the scenes whose views import it. A token reaches the scenes whose views' files name it; a token no file of the product names is read by BuffCore's components, so it reaches every scene.

Done when the snapshot's `report.json` and `design.json` are committed with the change.

## A new component, as its own change

A component enters the design system before a screen uses it, in a change of its own (`type: design` in `plan/changes/`, the `ape-plan-change` skill):

1. Write `design/components/<Name>.tsx`, reading only tokens; give every word as a prop (the caller's `t()`).
2. Write `<Name>Showcase` in `design/components/<Name>.showcase.tsx` with every state side by side, its words through `t()`; export it from the surface's `src/prototype/views.ts` and add its scene to `design/showcase.ts`.
3. `pnpm ape design check`, then `pnpm ape prototype snapshot --scene <its key>` while you work (`--scene 'design-*'` for the whole showcase), and one full snapshot when the change is done (the `ape-prototype` skill).
4. Commit with the snapshot's `report.json`, `data.json` and `design.json`; the commit is approved like any look. Then the screens use it, in their own change.

A component BuffCore lacks that any product would need the same way is a request to BuffCore (the `ape-request` skill), not a product component.

Done when its commit holds the component, its showcase scene and the passing snapshot's report.
