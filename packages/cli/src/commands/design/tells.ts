// Advisory patterns in common JSX and theme declarations. These reads don't resolve expressions.
import { fontFileSuffix } from '@buffcore/tokens';
import { code } from './rules.ts';

export interface Tell {
  kind:
    | 'titles'
    | 'mono'
    | 'chips'
    | 'cards'
    | 'tints'
    | 'width'
    | 'font'
    | 'reference'
    | 'starter';
  file: string;
  line: number;
  family?: string;
  /** A picture `design/references.md` names. */
  path?: string;
  /** The starter theme whose brand color the product still has. */
  base?: string;
}

interface Tag {
  name: string;
  props: string;
  at: number;
  open: number;
  close: number;
  end: number;
  children: Tag[];
  parent?: Tag;
  previous?: Tag;
}

// Quoted attributes and inline styles can contain angle brackets. Only pair matching JSX tags.
const TAG =
  /<(\/?)([A-Za-z][\w.:-]*|(?=>))((?:[^<>{}'"`]|"[^"\n]*"|'[^'\n]*'|`[^`]*`|\{(?:[^{}]|\{[^{}]*\})*\})*)>/g;

function tags(text: string): Tag[] {
  const found: Tag[] = [];
  const stack: Tag[] = [];
  for (const match of text.matchAll(TAG)) {
    const [markup, closing, name = '', props = ''] = match;
    const at = match.index;
    const end = at + markup.length;
    const parent = stack.at(-1);
    if (closing) {
      if (parent?.name === name) {
        parent.close = at;
        parent.end = end;
        stack.pop();
      }
      continue;
    }
    const tag = {
      name,
      props,
      at,
      open: end,
      close: end,
      end,
      children: [],
      parent,
      previous: parent?.children.at(-1),
    };
    found.push(tag);
    parent?.children.push(tag);
    if (!props.endsWith('/')) stack.push(tag);
  }
  return found;
}

const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length;
const body = (tag: Tag, text: string) => text.slice(tag.open, tag.close);

function literal(text: string): string | undefined {
  const trimmed = text.trim();
  const quoted = /^\{\s*(?:"([^"\r\n]*)"|'([^'\r\n]*)')\s*\}$/.exec(trimmed);
  return quoted?.[1] ?? quoted?.[2] ?? (/^[^<>{}]+$/.test(trimmed) ? trimmed : undefined);
}

const HEADING = /^(?:h[1-6]|[A-Z]\w*(?:Heading|Title)|Heading|Title)$/;
const HEADING_PROP =
  /\b(?:role\s*=\s*\{?\s*['"]heading|variant\s*=\s*\{?\s*['"](?:display|heading-[123]|title))['"]/;
const ICON = /^(?:Icon|[A-Z]\w*Icon)$/;

function iconTitles(all: Tag[], text: string): Tag | undefined {
  const headings = all.filter(
    (tag) => HEADING.test(tag.name) || (tag.name === 'Text' && HEADING_PROP.test(tag.props)),
  );
  if (headings.length < 4) return;
  if (
    headings.every(
      ({ previous, at }) =>
        previous && ICON.test(previous.name) && !text.slice(previous.end, at).trim(),
    )
  )
    return headings[0];
}

function styling(tag: Tag, text: string): string {
  const rule = /\b(?:style|contentContainerStyle)\s*=\s*\{\s*styles\.(\w+)\s*\}/.exec(
    tag.props,
  )?.[1];
  const declaration = rule && new RegExp(`\\b${rule}\\s*:\\s*\\{([^{}]*)\\}`).exec(text)?.[1];
  return declaration ? `${tag.props}\n${declaration}` : tag.props;
}

const MONO =
  /(?:^|\s)mono\b(?:\s*=\s*\{\s*true\s*\}|(?!\s*=))|\bfont-mono\b|\.font(?:\.mono\b|\[['"]mono['"]\])/;
const FIGURE = /^(?:(?:[A-Z]{3}\s+)?[+-]?\d[\d,.:/%° -]*(?:\s*[\p{L}%°]+)?|\S*\d\S*)$/u;
const ID_OR_COMMAND = /^(?:id\s*:|(?:ape|git|pnpm|npm|npx|node|curl|cd|ls|echo|docker)\s+\S)/i;

function monoProse(all: Tag[], text: string): Tag | undefined {
  const prose = all.filter((tag) => {
    const words = literal(body(tag, text));
    return (
      words &&
      /^[\p{L}\p{N}\s’'.,!?°:%+-]+$/u.test(words) &&
      /\p{Ll}{2}/u.test(words) &&
      !FIGURE.test(words) &&
      !ID_OR_COMMAND.test(words) &&
      MONO.test(styling(tag, text))
    );
  });
  return prose.length >= 4 ? prose[0] : undefined;
}

const MAP = /\.map\(\s*(?:\([^()]*\)|[\w$]+)\s*=>\s*(?:\{\s*return\s*)?\(?\s*(?=<)/g;
const CHIP = /^(?:[A-Z]\w*)?(?:Chip|Badge)$/;
const within = (all: Tag[], outer: Tag) =>
  all.filter((tag) => tag.at >= outer.open && tag.at < outer.close);

function unconditional(tag: Tag, row: Tag, text: string): boolean {
  for (let child = tag; child !== row && child.parent; child = child.parent) {
    const gap = text.slice(child.previous?.end ?? child.parent.open, child.at);
    if (/[{?:]/.test(gap.replace(/\{[^{}]*\}/g, '').replace(/^\s*\}/, ''))) return false;
  }
  return true;
}

function rowChips(all: Tag[], text: string, rows: Tag[]): Tag[] {
  const repeated: Tag[] = [];
  const fixed: Tag[] = [];
  for (const row of rows) {
    const withinRow = within(all, row).filter((tag) => CHIP.test(tag.name));
    const always = withinRow.filter((tag) => unconditional(tag, row, text));
    if (always.length === 0) continue;
    repeated.push(row);
    const chip = always[0];
    if (withinRow.length === 1 && chip && literal(body(chip, text))) fixed.push(row);
  }
  return repeated.length >= 3 ? repeated.slice(0, 1) : fixed;
}

const CARD = /^(?:[A-Z]\w*)?(?:Card|Panel)$/;

function nestedCards(all: Tag[]): Tag | undefined {
  const nested = all.filter((tag) => {
    if (!CARD.test(tag.name)) return false;
    for (let parent = tag.parent; parent; parent = parent.parent)
      if (CARD.test(parent.name) && tag.at < parent.close) return true;
    return false;
  });
  return nested.length >= 3 ? nested[0] : undefined;
}

const ROW = /^(?:[A-Z]\w*)?(?:Row|ListItem)$|^li$/;
const BOX = /^(?:View|div|span|Box|Stack|Pressable)$/;
const BACKGROUND = /\b(?:background(?:Color)?\s*[:=]|bg\s*=)\s*([^},]+)/g;
const TINT = /\b(surface-[\w-]+|[\w-]+-tint(?:-strong)?)\b/g;

function rowTints(all: Tag[], text: string, rows: Tag[]): Tag | undefined {
  const tokens = (tag: Tag) =>
    [...styling(tag, text).matchAll(BACKGROUND)].flatMap(([, value]) =>
      [...(value ?? '').matchAll(TINT)].map(([token]) => token),
    );
  const inRow = (row: Tag) =>
    [row, ...within(all, row).filter(({ name }) => BOX.test(name))].flatMap(tokens);
  const mapped = rows.find((row) => new Set(inRow(row)).size >= 3);
  if (mapped) return mapped;
  const colored = all
    .filter(({ name }) => ROW.test(name))
    .map((row) => ({ row, colors: inRow(row) }))
    .filter(({ colors }) => colors.length);
  if (colored.length >= 3 && new Set(colored.flatMap(({ colors }) => colors)).size >= 3)
    return colored[0]?.row;
}

const SCREEN = /\/src\/(?:screens\/.*|.*(?:Screen|View))\.tsx$/i;
const RESPONSIVE =
  /\b(?:useWindowDimensions|useMediaQuery|useBreakpoint\w*|breakpoints?|matchMedia)\b|\bDimensions\.get\b|@(?:media|container)\b|\b(?:width|\w*Width|isWide|isDesktop|wide(?:Layout)?|desktop(?:Layout)?|compact)\s*(?:[<>?]|[!=]==?)|[<>]=?\s*(?:\w+\.)?width\b/;
const MAX_WIDTH =
  /\bmaxWidth\s*(?::\s*|=\s*\{?\s*)(?:(\d+(?:\.\d+)?)\s*(?=[,}]|$)|['"](\d+(?:\.\d+)?)px['"])/;

function narrowScreen(all: Tag[], text: string, file: string): Tag | undefined {
  if (!SCREEN.test(file) || RESPONSIVE.test(text)) return;
  const returns = new Set(
    [...text.matchAll(/(?:\breturn|=>)\s*\(?\s*(?=<)/g)].map((m) => m.index + m[0].length),
  );
  const roots = all.filter(
    ({ parent, at }) => (!parent || parent.end === parent.open) && returns.has(at),
  );
  if (roots.length !== 1) return;
  let outer = roots[0];
  while (outer) {
    const match = MAX_WIDTH.exec(styling(outer, text));
    const max = match?.[1] ?? match?.[2];
    if (max && Number(max) > 0 && Number(max) < 560) return outer;
    if (!/^(?:AppFrame|Page)?$/.test(outer.name) || outer.children.length !== 1) return;
    outer = outer.children[0];
  }
}

/** For most patterns, one location per affected file is sufficient. */
export function screenTells(file: string, source: string): Tell[] {
  // Long generated lines can contain style keys too large for the declaration regex.
  if (!file.endsWith('.tsx') || source.split('\n').some((line) => line.length > 8_192)) return [];
  const text = code(source);
  const all = tags(text);
  const starts = new Set([...text.matchAll(MAP)].map((m) => m.index + m[0].length));
  const rows = all.filter((tag) => starts.has(tag.at));
  const at = (kind: Tell['kind'], tag?: Tag): Tell[] =>
    tag ? [{ kind, file, line: lineAt(text, tag.at) }] : [];
  return [
    ...at('titles', iconTitles(all, text)),
    ...at('mono', monoProse(all, text)),
    ...rowChips(all, text, rows).flatMap((row) => at('chips', row)),
    ...at('cards', nestedCards(all)),
    ...at('tints', rowTints(all, text, rows)),
    ...at('width', narrowScreen(all, text, file)),
  ];
}

const SYSTEM_FONT =
  /^(?:(?:ui-)?(?:serif|sans-serif|monospace|rounded)|system-ui|cursive|fantasy|emoji|math|fangsong|inherit|default|-apple-system|BlinkMacSystemFont|Arial|Helvetica(?: Neue)?|Segoe UI|Roboto|Tahoma|Verdana|Georgia|Times New Roman|Courier New|Menlo|Monaco|Consolas|SF (?:Mono|Pro(?: Text| Display)?)|Apple Color Emoji|Segoe UI Emoji|Noto Color Emoji)$/i;
const normalize = (family: string) => family.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const FONT_ASSET = /\.(?:ttf|otf|woff2?|ttc)$/i;

export function themeFonts(files: Record<string, string>): Tell[] {
  const found = new Map<string, Tell>();
  for (const [file, source] of Object.entries(files)) {
    const text = code(source);
    for (const block of text.matchAll(/\bfont['"]?\s*:\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      for (const stack of (block[1] ?? '').matchAll(
        /\b(?:display|body|mono)['"]?\s*:\s*\[([^\]]*)\]/g,
      )) {
        const primary = /^\s*(['"])([^'"\r\n]+)\1/.exec(stack[1] ?? '');
        const family = primary?.[2]?.trim();
        if (!family || SYSTEM_FONT.test(family) || found.has(normalize(family))) continue;
        const at =
          block.index + block[0].indexOf('{') + 1 + stack.index + stack[0].indexOf('[') + 1;
        found.set(normalize(family), {
          kind: 'font',
          file: `design/${file}`,
          line: lineAt(text, at + (primary?.[0].indexOf(primary[1] ?? '') ?? 0)),
          family,
        });
      }
    }
  }
  return [...found.values()];
}

const FONT_FACE = /@font-face\s*\{[^}]*?\bfont-family\s*:\s*['"]?([^'";}\r\n]+)/gi;
const FONT_MAP = /(?:\b(?:fonts|\w+\s*:\s*Fonts)\s*[:=]\s*|\buse(?:Shell)?Fonts\(\s*)\{([^{}]*)\}/g;
const FONT_KEY = /(?:['"]([^'"\r\n]+)['"]|([\w-]+))\s*:/g;
const FONT_REQUIRE =
  /(?:['"]([^'"\r\n]+)['"]|([\w-]+))\s*:\s*require\(\s*['"][^'"\r\n]+\.(?:ttf|otf|woff2?|ttc)['"]/gi;

export function unloadedFonts(fonts: Tell[], sources: string[], assets: string[]): Tell[] {
  const names = new Set<string>();
  for (const source of sources) {
    const text = code(source);
    for (const [, family] of text.matchAll(FONT_FACE)) names.add(normalize(family ?? ''));
    for (const [, map] of text.matchAll(FONT_MAP))
      for (const [, quoted, bare] of (map ?? '').matchAll(FONT_KEY))
        names.add(normalize(quoted ?? bare ?? ''));
    for (const [, quoted, bare] of text.matchAll(FONT_REQUIRE))
      names.add(normalize(quoted ?? bare ?? ''));
  }
  // A font file is named from its family (`InterVariable.woff2`, `JetBrainsMono-Bold.ttf`), the
  // rule the console loads `design/fonts/` by (`themeFontFiles`); `RobotoMono` is not "Roboto".
  const stems = assets.map((asset) => (asset.split(/[/\\]/).at(-1) ?? '').replace(FONT_ASSET, ''));
  return fonts.filter(({ family }) => {
    const name = normalize(family ?? '');
    if (!name || names.has(name)) return false;
    return !stems.some((stem) => fontFileSuffix(stem, family ?? '') !== undefined);
  });
}
