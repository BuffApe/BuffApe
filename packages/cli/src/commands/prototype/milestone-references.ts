import { dataReferences } from './milestone-data.ts';
import { hiddenLoad } from './milestone-hidden.ts';
import { manifestReferences, tsconfigReferences } from './milestone-manifests.ts';
import { inProse, tokenize } from './milestone-tokens.ts';

/**
 * What R2's scan understands, by file. An allow-list: code, CSS, pages, package manifests and
 * tsconfigs are read and their references followed; a JSON data file's strings that name a file or
 * folder are followed (milestone-data.ts); assets and plain documents have none.
 * Any other file (a preprocessor style, a framework component, MDX, a bundler, transpiler or CSS
 * pipeline configuration other than a stock one, milestone-stock.ts) and any form inside a known
 * file it cannot follow is `blocked`.
 */
export type FileKind =
  | 'code'
  | 'style'
  | 'page'
  | 'markdown'
  | 'manifest'
  | 'tsconfig'
  | 'data'
  | 'leaf'
  | 'blocked';
/**
 * `module` resolves like an import, `entry` like a package entry, `tsconfig` like `extends`;
 * `folder` is every file below a folder, each read as its own kind (a stock bundler's).
 */
export type Mode = 'module' | 'entry' | 'tsconfig' | 'url' | 'style' | 'page' | 'folder';
export type Reference = readonly [Mode, string];
/**
 * Why a file blocks the scan: it reads the disk when it runs, it names a path outside the
 * repository, or the scan cannot read it or what it names.
 */
export type Why = 'disk' | 'outside' | 'unread';

/** A bundler, transpiler or CSS pipeline configuration: unreadable unless stock. */
export const TOOLCHAIN =
  /(^|\/)(?:(?:vite|vitest|webpack|rollup|rspack|rsbuild|metro|babel|postcss|tailwind|next|nuxt|astro|svelte|remix|esbuild|tsup|snowpack|parcel)\.config\.[\w.]+|\.babelrc(?:\.\w+)?|\.swcrc|\.postcssrc(?:\.\w+)?|\.parcelrc)$/i;
const LEAF =
  /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|tiff?|heic|woff2?|ttf|otf|eot|mp3|mp4|m4a|wav|ogg|webm|mov|txt|pdf|ya?ml|toml|lock|csv|tsv|xml|map|wasm|sh|ps1|bat|cmd|example|gitkeep)$/i;
const NAMED =
  /(^|\/)(?:Dockerfile|Containerfile|CODEOWNERS|LICENSE|NOTICE|README|CHANGELOG|Makefile|Procfile|gitignore|\.gitignore|\.gitattributes|\.dockerignore|\.npmignore|\.easignore|\.npmrc|\.nvmrc|\.node-version|\.editorconfig|\.browserslistrc|\.watchmanconfig|\.prettierignore|\.env(?:\.[\w.-]+)?)$|(^|\/)\.(?:githooks|husky)\/[^/]+$|(^|\/)\.codex\/rules\/[^/]+\.rules$/i;

/** A file's kind by its name, whatever its letter case (`Metro.config.cjs` is Metro's). */
export function fileKind(file: string): FileKind {
  const path = file.toLowerCase();
  if (TOOLCHAIN.test(path)) return 'blocked';
  if (/(^|\/)[jt]sconfig[^/]*\.json$/.test(path)) return 'tsconfig';
  if (/(^|\/)package\.json$/.test(path)) return 'manifest';
  if (/\.[cm]?[jt]sx?$/.test(path)) return 'code';
  if (/\.json$/.test(path)) return 'data';
  if (/\.css$/.test(path)) return 'style';
  if (/\.(?:html?|svg)$/.test(path)) return 'page';
  if (/\.(?:md|markdown)$/.test(path)) return 'markdown';
  return LEAF.test(path) || NAMED.test(path) ? 'leaf' : 'blocked';
}

/** The references of one read file at `path`, or why it blocks the scan. */
export function references(kind: FileKind, text: string, path: string): Reference[] | Why {
  if (kind === 'code') return codeReferences(text, !/\.[cm]?ts$/i.test(path));
  if (kind === 'style') return styleReferences(text);
  if (kind === 'page') return pageReferences(text);
  const found =
    kind === 'manifest'
      ? manifestReferences(text)
      : kind === 'tsconfig'
        ? tsconfigReferences(text)
        : kind === 'data'
          ? dataReferences(text)
          : [];
  // Plain Markdown imports nothing; an import or export line outside a code fence is MDX.
  const mdx =
    kind === 'markdown' &&
    /^(?:import|export)\s/m.test(text.replace(/^(```|~~~)[\s\S]*?^\1/gm, ''));
  return found && !mdx ? found : 'unread';
}

/** A plain string literal: no escape, no line break, so what is read is what loads. */
const LITERAL = String.raw`(['"])([^'"\\\n]*)\1`;
/** `import` or `require` as a word of code: not a member (`x.import`), private name or longer word. */
const KEYWORD = /(?<![\w$#])(?<![^.]\.|^\.)(import|require)(?![\w$])/g;
const FROM = /(?<![\w$'"/.\-@#])from\s*(['"])/g;
// Not `var`: in a CommonJS file `var require;` keeps the injected `require`, which loads anything.
const OWN = /\b(?:const|let|function|class)\s+require\b/g;
const URLS = new RegExp(
  String.raw`\bnew\s+URL\s*\(\s*${LITERAL}\s*,\s*import\.meta\.url\s*\)`,
  'g',
);
/** Reading the disk at run time: `fs`, `__dirname`, `__filename` (and a bare `import.meta.url`). */
const DISK = /(['"])(?:node:)?(?:fs|fs\/promises)\1|\b__(?:dirname|filename)\b/;
const AFTER = {
  literalCall: new RegExp(String.raw`^\s*\(\s*${LITERAL}\s*[,)]`),
  literal: new RegExp(String.raw`^\s*${LITERAL}`),
  // `import.meta.env`, or a typed `(import.meta as T).env`; `url` only in a literal `new URL`.
  meta: /^\s*\.\s*meta\s*(?:\.\s*(?:env|hot|main|url)\b|\s+as\s+[^)]*\)\s*\.\s*(?:env|hot)\b)/,
};

/**
 * Every `import`, `require` and `from` in the code (milestone-tokens.ts: not in a comment, string,
 * template, regular expression or JSX text) either names a plain literal or blocks the scan; so
 * does any other use of `require` or `import`. `disk` lets a stock script read the disk
 * (milestone-stock.ts).
 */
export function codeReferences(source: string, jsx: boolean, disk = false): Reference[] | Why {
  const read = tokenize(source, jsx);
  if (!read || hiddenLoad(read)) return 'unread';
  const { code: text, prose } = read;
  const meta = /\bimport\s*\.\s*meta\s*\.\s*url\b/.test(text.replace(URLS, ''));
  if (!disk && (meta || DISK.test(text))) return 'disk';
  const inCode = (match: RegExpMatchArray) => !inProse(prose, match.index ?? 0);
  const found: Reference[] = [];
  for (const match of text.matchAll(URLS)) found.push(['url', match[2] as string]);
  for (const match of [...text.matchAll(FROM)].filter(inCode)) {
    const literal = AFTER.literal.exec(text.slice((match.index ?? 0) + 4));
    if (!literal) return 'unread';
    found.push(['module', literal[2] as string]);
  }
  // A file with its own `require` binding uses it as any value; its literal calls still count.
  const own = [...text.matchAll(OWN)].some(inCode);
  for (const match of [...text.matchAll(KEYWORD)].filter(inCode)) {
    const start = (match.index ?? 0) + (match[1] as string).length;
    const after = text.slice(start, start + 400);
    const call = AFTER.literalCall.exec(after)?.[2];
    const spec = match[1] === 'import' ? imported(after) : own ? (call ?? null) : call;
    if (spec === undefined) return 'unread';
    if (spec) found.push(['module', spec]);
  }
  return found;
}

/**
 * `import('x')`, `import 'x'` (or `import"x"`), a binding import (its `from` names the module) and
 * `import.meta` with `env`, `hot`, `main` or a literal `url`: anything else blocks.
 */
function imported(after: string): string | null | undefined {
  if (/^\s*\(/.test(after)) return AFTER.literalCall.exec(after)?.[2];
  if (/^\s*\.\s*meta\b/.test(after)) return AFTER.meta.test(after) ? null : undefined;
  if (/^\s*['"]/.test(after)) return AFTER.literal.exec(after)?.[2];
  return /^\s*[\p{ID_Start}$_{*]/u.test(after) ? null : undefined;
}

/**
 * The at-rules that pull a file in by a string: `@import`, Tailwind's `@plugin`, `@config`,
 * `@reference` and `@source` (a folder it scans for class names). An at-rule, a function and a
 * keyword are case-insensitive in CSS, so are these patterns.
 */
const AT_RULES = /@(?:import|plugin|config|reference|source)\s+(?:not\s+)?(['"])([^'"\n]+)\1/gi;
const STYLES = [
  AT_RULES,
  /\burl\(\s*(['"]?)([^'")\s]+)\1\s*\)/gi,
  // A quoted address may hold a space.
  /\burl\(\s*(['"])([^'"\n]*)\1\s*\)/gi,
];
/** CSS modules' `composes … from` and `@value … from`: only in a style sheet (a page may say "from"). */
const MODULES = /\bfrom\s+(['"])([^'"\n]+)\1/g;
/**
 * `@import`, `@plugin`, `@config`, `@reference`, `@source`, `url()` and `image-set()` strings and, in a
 * style sheet, CSS modules' `composes … from` and `@value … from`. A target that does not resolve in
 * the repository blocks (milestone-inputs.ts).
 */
function styleReferences(text: string, page = false): Reference[] {
  const found: Reference[] = [];
  for (const pattern of page ? STYLES : [...STYLES, MODULES])
    for (const match of text.matchAll(pattern)) found.push(['style', match[2] as string]);
  for (const set of text.matchAll(/image-set\(([^)]*)\)/gi))
    for (const match of (set[1] as string).matchAll(/(['"])([^'"\n]+)\1/g))
      found.push(['style', match[2] as string]);
  return found;
}

/** An opening tag other than a link (`a`, `area`); a quoted `>` stays inside its attribute. */
const TAGS = /<(?!\/|a[\s>]|area[\s>]|!)[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const ATTRIBUTE = /\b(src|href|xlink:href|poster|data|srcset)\s*=\s*(?:(['"])([\s\S]*?)\2)?/gi;
const SCRIPTS = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

/** A page or SVG: loading attributes, inline styles and inline scripts; import maps block. */
function pageReferences(text: string): Reference[] | Why {
  if (/<base\b|\bsrcdoc\s*=|type\s*=\s*['"]?importmap/i.test(text)) return 'unread';
  // A page's own styles resolve like its attributes: `/x` is served from its folder or public/.
  const found: Reference[] = styleReferences(text, true).map(([, spec]) => ['page', spec]);
  for (const tag of text.matchAll(TAGS))
    for (const match of tag[0].matchAll(ATTRIBUTE)) {
      if (match[3] === undefined) return 'unread';
      const values =
        match[1]?.toLowerCase() === 'srcset'
          ? match[3].split(',').map((entry) => entry.trim().split(/\s+/)[0] ?? '')
          : [match[3]];
      for (const value of values) found.push(['page', value]);
    }
  for (const script of text.matchAll(SCRIPTS)) {
    const inline = codeReferences(script[2] as string, false);
    if (typeof inline === 'string') return inline;
    found.push(...inline);
  }
  return found;
}
