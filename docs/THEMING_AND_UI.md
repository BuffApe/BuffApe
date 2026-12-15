# Theming and UI

BuffCore owns the token system, themes and their switching, the starter themes, branding and the shell components. A product owns its visual identity: its theme, its own tokens, and its components.

BuffCore ships a neutral default and starter themes.

## Packages

All in v0.1:

| Package | Owns |
|---|---|
| `@buffcore/tokens` | Token pipeline, semantic token names and style choices, the neutral default and starter themes with their modes, theme and brand checks |
| `@buffcore/ui` | React Native app components |
| `@buffcore/app-shell` | Runtime theming and the mode setting; sign-in, account and settings flows; embedded preview (v0.2); profile mode, the account and privacy screens (v0.5); forgot password, "Report a problem" and the maintenance notice (v0.6) |
| `@buffcore/admin-shell` | React DOM admin components |

A product keeps its theme in `design/theme.ts` ([the design system](#the-design-system-design), below). It registers it for the app with `configureThemes(theme)` in the app's entry file (Unistyles needs the themes before any component loads; `@buffcore/app-shell/themes`), builds the shell with `createAppShell({ api, product, catalogs })`, and passes the theme to the admin console (`createAdmin({ apiUrl, product, theme, sections })`) ([ARCHITECTURE.md](ARCHITECTURE.md)).

`<AppShell>` goes in each route group's layout, not at the router's root: there, the profile picker and the sign-in screens replace the router's stack, which unmounts and loses the address. On the web the app shares the API's sign-in cookie with the console, so staff signed in there with no member account of their own see "You're signed in as staff" (`StaffView`: sign out, or open the console at `createAppShell({ console })`), never the member screens. `api.services` names the product's own services beside the API (a speech service, say): `api.fetch(url, init)` sends them the same credentials as the API gets, a paired device's in profile mode included, and refuses any other address (v0.7.2).

## Themes: one set of components, many looks

A **theme** is a complete set of token values plus a few style choices. Every component reads only semantic tokens, so two products on the same components can look nothing alike: a calm, rounded app for children, a dense, square tool for accountants, a bold editorial site.

| A theme sets | Examples |
|---|---|
| **Color** | `surface-*`, `text-*`, `border-*`, `brand-*` (solid, hover, tint, tint-strong, ink, on-solid), `success-*`, `attention-*`, `error-*`, `info-*`, `focus-ring` |
| **Typography** | Display and body families (with a fallback font per script), sizes, line heights, weights, tracking |
| **Shape** | Corner radius per size, border widths |
| **Space and density** | Spacing scale, control sizes, touch targets, layout widths; `comfortable` or `compact` |
| **Depth** | Elevation and shadows, or none |
| **Motion** | Durations, easings, distance; `calm` or `lively` |
| **Style choices** | Controls: `pill`, `rounded` or `square`. Surfaces: `flat`, `outlined` or `raised`. Icons: stroke weight |

- **Modes** sit inside a theme: light and dark always, high contrast from v0.1, and product extras (e.g. a tutoring app: warm reading).
- **A product theme extends one starter theme,** one level deep: it overrides only the slots that make it different and adds its own tokens and modes. Starter themes change with BuffCore releases; the product's overrides stay put.
- **Small controls:** Neutral and Soft set `control-sm` to their `target` (44 px). Products may override `size['control-sm']` in their theme; app buttons still enforce `target` as their minimum touch size.

```ts
// a tutoring app (illustrative)
import { extendTheme, themes } from '@buffcore/tokens';

export const acme = extendTheme(themes.neutral, {
  key: 'acme',
  label: 'a tutoring app',
  color: { light: { 'brand-solid': '#1e59cd' /* … */ }, dark: { 'brand-solid': '#9bbeff' /* … */ } },
  font: { display: ['Atkinson Hyperlegible Next'], body: ['Atkinson Hyperlegible Next'] },
  tokens: { light: { 'mastery-0': '…' /* subject, mastery, turn, highlight */ } },
  modes: { 'warm-reading': 'light' }, // a new mode starts from an existing one
});
```

- **A product may add tokens** (e.g. a tutoring app: subject ramps, `mastery-0…4`, `turn-*`, `highlight-read`).
- **Typed product tokens:** define a `tokenNames` map with `as const` (for example `BrandInk: 'color'`, `'radius-card': 'radius'`, `'shadow-raised': 'shadow'`), extend `ThemeTokenNames` in `@buffcore/tokens` with its type, and pass the map and matching values to `extendTheme`.
- **Fonts:** a theme names its families; the product passes the files with `createAppShell({ fonts: { 'Family Name': require('./font.ttf') } })`, and the shell loads them (expo-font) before it shows the app, carrying on with system fonts, and reporting the error, if one fails. The admin serves its fonts itself: `apps/admin/src/fonts.ts` imports the starter themes' families from their `@fontsource/*` packages, so no page asks a font CDN. **The design system's own fonts** go in `design/fonts/`, each file named from its family (`InterVariable.woff2`, `Fraunces-SemiBold.woff2`, `JetBrainsMono-500.ttf`: `Bold` or `700` gives the weight, `Italic` the style; a file named only by its family, or with `Variable` in its name, covers every weight unless the family has single-weight files too). The console's Vite plugin (`adminConsole`) serves and builds them under `/_fonts/` and lists them in the page, and the console, its prototype viewer and its scenes give each family the theme names an `@font-face` from them (`themeFontFiles`, `fontFaceCss` in `@buffcore/tokens`); a family with no file, or a file that fails to load, is left to the system. The app does not find them by itself: its `fonts` map takes one line per family, written by hand (`Fraunces: require('../../../design/fonts/Fraunces.ttf')`), because the prototype's milestone scan refuses `require.context`, the only way Metro could list a folder. Give the app a TTF or OTF file: expo-font loads only those on iOS and Android, and they work on the web too. A WOFF2 file is for the console and the web only.
- **What a theme can't change:** structure and behavior. Screens, flows, the frame and the rules (feedback colors with icons and labels, accessibility, safety and consent text) stay the same. A truly different layout is product code, through slots and product components.

**BuffCore's own design system.** BuffCore has its own design system: the generic components, the token structure and the starter themes (Clear: white and ink, a blue brand, 8 px corners; Warm: cream grounds, serif headings in the platform's Georgia or serif over Public Sans, a rust brand, 14 px corners; Bold: a dark ground in light and dark mode, heavy tight headings, a lime pill button; Neutral: Public Sans, a slate brand, rounded controls, outlined panels; Soft: Nunito, a plum brand, pill controls, raised panels; Compact to come). The Brand step offers Clear, Warm and Bold, plus the starter a product already uses, shown side by side in the playground's prototype. A new product extends one starter theme.

## The design system (`design/`)

A product keeps its design system in one folder at its root, so a change of look — and of its words — is a change there, checked and seen in every scene (W5; the `ape-design-system` skill has the steps; PROCESS.md, stage 3):

| File | Holds |
|---|---|
| `design/DESIGN.md` | The contract: direction; **voice, tone and character**; visual theme; color roles; typography; components; layout and density; motion; depth; do's and don'ts; the agent guide |
| `design/manifest.json` | Its identity and provenance: `schemaVersion` (`buffcore-design-system/v1`), `id` (the product's name), `name`, `source`, and the declared `DESIGN.md` and `theme.ts` |
| `design/theme.ts` | The product's `theme` (a starter theme, or one made with `extendTheme`); the app, the admin console and `prototype/scenes.ts` take it from here |
| `design/looks.ts` | Optional: `looks`, up to three looks of the product's own (`{ theme, line, voice }`, each theme extending a starter) that the studio's Brand step offers before one is picked; the picked one becomes `design/theme.ts` (`export const theme = looks[n].theme`) |
| `design/references.md` | The reference study: each picture under `## Pictures` (`~/refs/<product>/…`, the pictures kept outside the repository), each product skipped under `## Skipped`, then what people expect and where the product can stand apart |
| `design/components/` | The product's own components, one per file named as the file (`Card.tsx` exports `Card`), built from BuffCore's and reading only tokens |
| `design/showcase.ts` | `showcase`: one scene per component, its view (`<Name>Showcase`) showing every state side by side; `prototype/scenes.ts` adds them to its scenes, so the snapshot's checks cover every state in every look it draws ([PROTOTYPE.md](PROTOTYPE.md)) |

- **BuffCore's own components have showcase views:** `@buffcore/app-shell/showcase` (the app's, from `@buffcore/ui`) and `@buffcore/admin-shell/showcase` (the admin's). A product made with `ape create` starts with their scenes in its showcase, in its theme; the playground's is the example. Their words are the shells' (`shell.showcase.*`, `admin.showcase.*`).
- **`ape design check [--json]`** reads the screens (each surface's `src/`, leaving out tests, `i18n/`, `prototype/` and the app's routes), `design/components/` and the design contract (`DESIGN.md`, `manifest.json`), comments skipped. It gives capped, source-level hints on repeated icons, monospace prose, chips, nested cards and tinted rows, as well as narrow screen layouts, unloaded theme fonts, a theme that still has its starter's brand color, and reference pictures `design/references.md` names that are not on this computer, with no effect on the exit code. It fails on:
  - the contract: no `design/DESIGN.md`, a missing required section (direction, voice, color, type, component, layout, do and don't, agent), a section with no body, or a missing/invalid `design/manifest.json` (schema, the product's `id`, `name`, `source`, the declared files);
  - a raw color: a hex color, a color function (`rgb(…)`, `hsl(…)`, `oklch(…)`), or a color style given a word other than `transparent`, `currentColor` or `inherit`;
  - a raw font: `fontFamily` given a string;
  - a raw size: a type, space or shape style (`fontSize`, `lineHeight`, `letterSpacing`, `padding…`, `margin…`, `gap`, `rowGap`, `columnGap`, `border…`) given a number other than 0, or a length in a string (`'8px'`). Widths, heights and positions may be numbers;
  - a component from outside the design system: an element imported from a package other than `@buffcore/ui`, `@buffcore/admin-shell` and `@buffcore/app-shell`, except React's own, React Native's layout primitives (`View`, `ScrollView`, `FlatList`, `SectionList`, `Image`, `Pressable`, `ActivityIndicator`, `KeyboardAvoidingView`) and `react-native-svg`. Relative imports are the product's own (its screens' parts and `design/components/`);
  - a file in `design/components/` with no scene in `design/showcase.ts` whose view is `<Name>Showcase`.
- **The hash:** sha256 over the tokens, resolved in every theme and mode the snapshot checks, and the sources in `design/components/`. `ape prototype snapshot` writes it into `report.json` (`design`), and the resolved tokens with each component's hash into `design.json` beside it, committed with the report. `ape design check --json` prints it too. The contract's prose is not in the hash; it is versioned with the commit.
- **`ape design diff --against <commit> [--json]`:** the tokens changed per theme and mode, and the component files added, changed or removed, against the `design.json` of the commit's newest snapshot; and the scenes they reach. A component reaches the scenes whose views import it (through relative imports); a token, the scenes whose views' files name it; a token no file of the product names is read by BuffCore's components and reaches every scene.
- **The critique** follows a passing snapshot when a look changes. Follow the [scoring order in `ape-critique`](../.claude/skills/ape-critique/SKILL.md#read-before-you-score) and write the scores in `design/critique.md`. A person approves the commit. See [the critique step](PROCESS.md#3--style-voice-design-system).
- **Three looks of the product's own:** after the plan, the studio's Brand turn studies products like it (`design/references.md`), writes three looks in `design/looks.ts`, and stops; the Brand step shows its progress, read from those files alone, then the three, each drawn by the real app in that look. In development the app registers a `look-preview` theme slot and draws a scene in the look the scene address's fragment carries (`#look=`, the look's change from its starter, so it never reaches a server and stays short). A product with an approved brand and no looks keeps its own.
- **A new component is its own change** (`type: design` in `plan/changes/`), approved like any look, before a screen uses it.
- **Choosing a look with a person is BuffApe's** (the theme panel); BuffCore keeps the format, the checks and the showcase. Without the cloud, start from one of the five directions in the `ape-design-system` skill (`references/directions/`: Clear and calm, Warm and human, Technical and precise, Bold and playful, Editorial and considered), then write the theme (`extendTheme`), the components and their showcase by hand: the skill's "Set it up by hand".

## Who changes the look

| Who | Changes | How |
|---|---|---|
| **The builder** (product owner, BuffApe customer) | The product's theme | In the prototype's theme panel: start from a starter theme, adjust it and watch every screen change; the theme is approved with a prototype version ([PROTOTYPE.md](PROTOTYPE.md)) |
| **End users** | Their mode | Light, dark, high contrast and the product's extras (labeled `shell.settings.mode.<mode>` in the product's catalog), in Settings; saved on the device (v0.1), defaulting to the device setting, or to the product's `mode` (`createAppShell` and `createAdmin`, 0.8.57) |
| **Organizations** (Scale) | Their brand | Logo, names, brand color within the checks below, on top of the product's theme |

A product's theme is a file in its repository (`design/theme.ts`; BuffCore's starter themes are in `@buffcore/tokens`), so every change has a version, a review and a rollback. Themes switch at runtime without a reload.

## Token pipeline

The theme files in the repository are what the apps run. They change by the agent (later also in the prototype's theme panel), and are approved with the prototype.

```
@buffcore/tokens/src/
  semantic.ts    the token names (public API) and style choices
  theme.ts       the Theme type
  themes/        Clear, Warm, Bold, Neutral and Soft (Compact later) → values per mode
  extend.ts      extendTheme: a product theme, one level deep
  checks.ts      checkTheme: every token in every mode, contrast, brand apart from success
  outputs/       css.ts → CSS variables (admin, web) · native.ts → plain values per mode (app)
```

- **No build step:** the admin console and web app call `toCss(theme)`; the app calls `toNative(theme)`.
- **Modes in CSS:** light under `:root`, the others under `[data-mode="dark"]` and `[data-mode="contrast"]`, on the root or any subtree; with no `data-mode`, the device's setting picks light or dark.
- **Theme checks** (contrast, color distance, every token set in every mode) are unit-tested and run on every prototype snapshot. The brand ramp generator for organization brands comes with `orgs` (Scale).
- **A product's own pairs:** `extendTheme(base, { checks: [['turn-ink', 'turn-bg', 4.5]] })` lists text-on-color pairs, as semantic or product token names with a minimum ratio, that `checkTheme` verifies in every mode beside BuffCore's; `contrastRatio(a, b)` is exported for the product's own tests. A product component's type, space and shape come from the theme's tokens, as `ape design check` holds them; its widths and heights may be numbers.
- **The studio's own look:** the studio's theme (`admin-shell`'s `workbench/theme.ts`) follows its design exactly, so it sets two checks aside with `allow: ['control-edges', 'status-words']`: its control edges (`border-control`, `border-strong`) are drawn below 3:1, and its status words (`success`, `attention`, `error` and `info`, `-ink` and `-on-solid`) keep their design colors below 4.5:1. The rendered-text check skips words drawn in those colors (`setAsideWords(theme, mode)`). The focus ring and every other word are still checked, and the contrast mode keeps every check. Its `control-sm` is 36 px. A product's theme leaves `allow` unset and keeps every check and 44 px targets. The studio's frame also turns on `StudioLook` (`admin-shell`'s `components/look.ts`): `Page`, `Tabs`, `Panel`, `Badge`, `Button` and `Chip` then draw the studio's design (a mono eyebrow, panels on `surface-card`, strong selected tabs, 24 px badges, medium-weight buttons). Nothing else sets it, so a product console's pages are unchanged.

## Runtime theming

`look = theme + mode + brand (Scale) + scale`

- **Mode:** the app or page provider chooses from the explicit or saved mode and reads the device once for the default. On the web, distinct styles keep separate rules even when their colors match in one mode, so each can update to its own colors in the next.
- **Scale:** the product sets a person's scale with `setScale(factor)` from `@buffcore/app-shell` (e.g. a tutoring app: 1.15 or 1.3 by grade) when the person using the app changes, and back to 1 when no one is. It multiplies type (sizes and line heights), spacing and control sizes (controls, touch target, icons, the bars) in every registered theme and mode, always from the values as designed, so 1 restores them exactly; layout widths (`width-*`), radii and borders stay, and a `compact` Page keeps its tighter spacing, scaled. BuffCore's components follow at once. A product's own sizes multiply by `useScale()` from `@buffcore/ui` (`28 * useScale()`), or by `theme.scale` in a stylesheet. An app prototype scene can set one too ([PROTOTYPE.md](PROTOTYPE.md#scenes-and-flows)).
- **Motion:** distance is multiplied by `motion-distance`. In the app, every animation asks `useReducedMotion()` from `@buffcore/ui` first: it is true when the system asks for reduced motion (the device's setting; in a browser, `prefers-reduced-motion`) or the theme's `motion-distance` is 0, and then things appear in place. BuffCore's components honor it (a `Sheet` appears without fading, a pressed `Button` doesn't shrink); products use it for their own animations. In the admin console, CSS sets `--motion-distance` to 0 under reduced motion.
- **How a change reaches every component:** on the web the app shell configures Unistyles without CSS variables, which carry only colors (a style already on the page would keep its old sizes until its component rendered again). It also marks every style function (`text: (variant) => ({ … })`) as reading the theme: Unistyles otherwise learns that only when a component first uses the stylesheet, so a screen first drawn after a change of scale or mode kept the values its stylesheets loaded with. The mark reaches the stylesheets created after `configureThemes`, which is why it runs in the entry file before any component loads. The app's Babel config gives the Unistyles plugin `autoProcessPaths: ['@buffcore/', 'packages/ui/', 'packages/app-shell/']` so both installed and linked components follow the theme in web exports.
- **Admin console:** the same tokens as CSS variables, at scale 1.0 with adult density. It follows the product's theme, in its own density.

Why Unistyles: [TECH_STACK.md](TECH_STACK.md).

## Brands and their checks

A product sets one brand (e.g. a tutoring app: Cobalt): logo (light, dark), app icon, splash, app and product name, email sender, support contact, and a brand color from which a full ramp is generated.

**Theme and brand checks** (a theme or brand can't be saved while one fails):

- Text and brand colors meet contrast in every mode: text ≥ 4.5:1 (7:1 in high contrast) on the surfaces it sits on, disabled text (`text-disabled`) included; control edges and the focus ring ≥ 3:1.
- The brand color is a minimum hue distance from the success color (e.g. a tutoring app: "not confused with correct green") and distinct from attention and error.
- Every required semantic token has a value in every mode.

**Scale, with `orgs`:** organization brands applied at sign-in or from a custom domain, inheritance (e.g. a tutoring app: a school inherits its district's brand), a brand preview, and white-label store apps (Expo app variants and EAS build profiles from the same `BrandConfig`).

## Accessibility baseline

- **WCAG 2.2 AA everywhere,** in both shells. A product may set a higher bar (e.g. a tutoring app: AAA for student reading text).
- **Feedback colors always come with an icon and a label.**
- **Disabled controls stay readable.** A child still reads a button while it waits. Disabled, a control looks inactive (a muted surface, `text-disabled` words at regular weight, no brand color) but never fades: its words keep 4.5:1 on its surface and on the page, and its edge (`border-control`) 3:1. A product's own controls do the same.
- **Reduced motion** stops movement: motion distance 0 in CSS, `useReducedMotion()` in the app.
- **The focus ring is for the keyboard.** On the web, both shells follow the browser's `:focus-visible`: Tab shows the ring, a tap or click doesn't (a tapped button that kept its ring looked ready to press).
- **Said once.** One live region per message: the app's `ActionBar` makes only status words a polite status, never the bar, so a product's own status inside it (a feedback that is `role="status"`) is not announced twice. A product's own status also sets `aria-live="polite"`: Android announces only live regions. A `Sheet` is one dialog named by its title: on the web React Native Web's modal is that dialog once it has appeared, and the panel inside is a plain view.

## Every language

From v0.1, in both shells, so adding a language never means redesigning a screen ([LOCALIZATION.md](LOCALIZATION.md)):

- **All strings through `t()`.** Components never hard-code user-facing text. Dates, numbers and money go through `Intl`.
- **RTL-ready.** Layouts use logical start and end only (never left and right); icons that point a direction (back, next, progress) mirror. Right-to-left languages can be switched on later without redesign. BuffCore tests its components right-to-left; a product does only once it lists a right-to-left locale ([FEATURES.md](FEATURES.md)).
- **Text expansion.** Layouts tolerate strings about 35% longer than English. The pseudo-locales `en-XA` (longer, accented) and `ar-XB` (mirrored) catch truncation and mirroring breaks in development.
- **A fallback font per script** in every theme (e.g. Noto Sans for Ethiopic, Chinese, Korean and Arabic), so no language shows missing glyphs.

## App components

`@buffcore/ui`: React Native ports of the design system's components, styled with Unistyles, keeping names and props.

**The frame:** Top bar → Page → Margin → Action bar. On phones the Margin folds into a strip above the Action bar; the product decides what it holds (e.g. a tutoring app: the tutor for students). The Sheet is the one overlay.

| Group | Components | Release |
|---|---|---|
| Core | Button (primary, secondary, ghost, tonal, danger; sm, md, lg), IconButton, Chip, Icon (Lucide, outline, 2px stroke), Text, TextField, Banner | v0.1 |
| Frame | AppFrame, TopBar, Page, ActionBar, Sheet; Page `density` and StepPath | v0.1; v0.2 |
| Settings | Switch, SettingRow, OptionList (language, mode) | v0.1 |
| Devices, profiles | BigChoice, DeviceCode, ProfilePicker, PinPad, ProfileGate (a sheet around a PinPad: the gate, which the product names) | v0.5 |
| Notifications | TimeSelect, NotificationList (the in-app list behind a bell) | v0.5 |

- **Not built yet:** SignInOptions, with Apple and Google sign-in (v0.7); DayPicker and NotifPreview, when a product screen needs them.
- **StepPath** shows progress through a short sequence (3 to 9 steps) as done, current and upcoming dots: `total`, `current` (from 0), an announced `label` ("Step 3 of 9") and an optional visible `caption` ("3 of 9") that narrow screens hide; strings come from the caller's `t()`.
- **Devices, the gate and notifications** take every word from the caller's `t()`, as functions where a word holds a value (`expiresLabel(time, seconds)`, `entered(count, length)`), and a `locale` for `Intl`: countdowns and waits (`formatWait`: `0:30`, `9:59`, through `Intl.DurationFormat`, else `00:30`), times of day (`formatTime`, `HH:MM` in and out), and when a notification came (`formatWhen`: "5 minutes ago", then the date). They are controlled: the caller checks a PIN or code on the server and sets the PinPad's `state` (`ready`, `checking`, `wrong`, `locked` with `lockedUntil`). The product names the gate (`ProfileGate`'s `title`, `ProfilePicker`'s `gateLabel`) and draws its own art. A wrong PIN is an attention note, never red.
- **Page `density`** is `comfortable` (the default) or `compact`, which tightens the Page's padding and default `gap` to smaller spacing tokens.
- **Page `transparent`** shows `surface-canvas` behind the content of its nearest `AppFrame`. The canvas stays visible while any transparent Page is mounted in that frame.
- **ActionBar `fullWidth`** puts the primary action on its own row and stretches it across the bar's content area.
- **Text `mono`** uses the theme's `font-mono` family and keeps the type variant's size, line height and weight.
- **Text** accepts declared theme color names and `tabular` for equal-width digits, and **TextField** offers `variant="quiet"` for a borderless input with a screen-reader label or `variant="pill"` for rounded ends.
- **`surface-card`** is an optional `color` override in each theme mode. It fills BigChoice and SettingRow at rest, Banner, and tinted Chip. Borders still use the existing hairline or tone border tokens. An omitted value keeps each component's usual fill. The theme check verifies contrast against text and control edges on this surface.
- **Sheet `closeButton`** (default `true`): `false` hides the X; the scrim, Esc and Android back still call `onClose`. The Sheet's and TopBar's titles are level-2 headings, so the screen's `heading-1` stays the only h1.
- **Interface text takes the layout direction** on the web: titles, labels, help, banner and status text spread `useTextDir()`. What people write (a typed value, a note) keeps the browser's guess from its first letter. A product does the same for its own chrome text.
- **The phone breakpoint** is `PHONE_BREAKPOINT` (600 points); `usePhone()` says whether the window is narrower. Products use these instead of copying 600.

### App icon names

<!-- app-icon-names -->
`apple`, `arrow-left`, `arrow-right`, `arrow-up-right`, `bell`, `book-open`, `bookmark`, `broadcast`, `calculator`, `calendar`, `chart-column`, `check`, `chevron-down`, `chevron-left`, `chevron-right`, `chevron-up`, `circle`, `circle-alert`, `circle-check`, `circle-dot`, `circle-help`, `clock`, `copy`, `credit-card`, `delete`, `download`, `ear`, `ellipsis`, `eraser`, `external-link`, `eye`, `file-text`, `filter`, `flag`, `flask-conical`, `footprints`, `globe`, `google`, `graduation-cap`, `grid`, `grip-vertical`, `hand`, `heart-handshake`, `highlighter`, `house`, `image`, `inbox`, `info`, `keyboard`, `layers`, `library`, `lightbulb`, `list-checks`, `list-ordered`, `loader-circle`, `lock`, `log-out`, `mail`, `map`, `maximize-2`, `menu`, `message-square-text`, `mic`, `mic-off`, `minus`, `moon`, `move`, `panel-right`, `panel-right-close`, `pause`, `pen-line`, `pencil`, `phone`, `play`, `plus`, `refresh-cw`, `rotate-ccw`, `search`, `settings`, `share`, `shield-check`, `sliders-horizontal`, `sparkles`, `sprout`, `square`, `square-check`, `star`, `sun`, `tag`, `target`, `trash-2`, `trending-up`, `triangle-alert`, `type`, `undo-2`, `user`, `user-plus`, `users`, `volume-2`, `volume-x`, `x`, `zap`, `zoom-in`
<!-- /app-icon-names -->

## Admin components

`@buffcore/admin-shell`: React DOM ports of the admin design, styled inline with the token CSS variables (no CSS build step). Patterns and screens are in [ADMIN_SHELL.md](ADMIN_SHELL.md).

| Group | Components | Release |
|---|---|---|
| Shell | AdminFrame with its TopBar, Rail, Page (crumbs, title, audit line, margin, action bar), ActionBar, ConfirmDialog, AuditLine, EnvBadge, Sheet | v0.1 |
| Controls | Button, IconButton, Chip, Badge, Banner, TextField, Select, Switch, SettingRow, CopyButton, Icon; TextArea; Choice (one of a few options, each with a line of help) | v0.1; v0.2; v0.4 |
| Data | DataList (sortable, no inline editing), KV, Panel, Tabs, Loading, EmptyState, ErrorState; JsonView; Metrics (a few numbers side by side), Meter (a share or a cap used), DayBars (a value by day), SparkBars (a small run of bars under a number); Markdown (a product's own Markdown, text only: headings, lists and bold, never HTML) | v0.1; v0.2; v0.4; v0.6 |
| The app inside | PreviewFrame; DeviceFrame (from `@buffcore/admin-shell/prototype`) | v0.2 |
| Later | CommandBar (when needed); StackBar, Funnel, Heatmap (with v0.8's funnel and retention dashboards) | |

**ActionBar `fullWidth`** works in the console as it does in the app. **Page `transparent`** explicitly clears the console's main content background so the canvas shows through.

## From prototype to product

Every change with screens starts as an approved prototype ([PROTOTYPE.md](PROTOTYPE.md)). Screens are views shared by the prototype and the app. Adding a component:

1. Read any reference design in `prototype/reference/` (for example an export from Claude Design) and the existing components.
2. Port it, keeping names, props and token usage: generic app components to `@buffcore/ui`, generic admin components to `@buffcore/admin-shell`, product components to the product's `design/components/`, with a showcase scene ([below](#the-design-system-design)).
3. Add a test for every state in the design (Vitest with Testing Library) and a scene for each state people see; `ape prototype snapshot` checks them in the looks it draws ([PROTOTYPE.md](PROTOTYPE.md)) and screenshots them, before the version is approved.
4. If a screen needs something the system lacks, add it to the design system as a proper component, not a one-off style. A product that needs a new shell component files a request ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md#product-requests)).

## What products own

Their theme (token values, style choices, modes), added tokens, scale and density settings, product components (in `design/components/`, with their showcase), sound, haptics, voice, and copy with its translations. A tutoring app's are in DESIGN_SYSTEM.md in its own repository: Cobalt, Atkinson Hyperlegible, subject families, the mastery ramp, warm reading, tutor and math components, and its voice and copy rules.
