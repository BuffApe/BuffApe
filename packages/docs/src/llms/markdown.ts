// A live doc as Markdown (CT25): the title as `#`, the summary, then each block in a Markdown form.
// Callouts are blockquotes led by their kind, steps a numbered list, tabs and accordions headings,
// code groups fenced blocks with their language, cards a list of links, images `![alt](URL)` at
// the media's absolute address. A block the release lacks, or at a version this doesn't know, is
// left out, as the page leaves it out.
//
// Escaping: titles, labels, captions and alt text are plain text, so Markdown's marks in them are
// escaped and their line breaks folded; where one starts a line, what would start a list, a setext
// heading or a rule is escaped too (`1\. Install`). Rich text is the doc's own Markdown, shown as
// its page shows it: raw HTML as text (`\<`), a link whose target the page drops (`javascript:`) as
// its words, an image as a link (the page draws none), and a fence it leaves open closed, so it
// can't swallow the rest of the document. Code is fenced with more backticks than it holds.
import type { SavedBlock } from '@buffcore/contracts/content';
import { safeHref } from '@buffcore/publish';

/** What a doc's Markdown needs: its words, its language's labels and the media's addresses. */
export interface MarkdownDoc {
  title: string;
  summary: string | null;
  body: readonly SavedBlock[];
}

export interface MarkdownContext {
  /** A callout's label in the doc's language (`docs.callout.<tone>`). */
  label(tone: string): string;
  /** An upload's absolute public URL, or null while it has none. */
  mediaUrl(uploadId: string): string | null;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are dropped from content
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Plain text on one line, with Markdown's marks escaped. */
export function plain(text: string): string {
  return text
    .replace(CONTROL, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>#|~]/g, '\\$&');
}

/**
 * Plain text that starts a line: also escaped, what would start a list item (`-`, `+`, `1.`, `1)`),
 * a setext underline or a rule (`=`, `-`). `*`, `#` and `>` are escaped wherever they are.
 */
export const plainLine = (text: string) =>
  plain(text)
    .replace(/^[-+=]/, '\\$&')
    .replace(/^(\d{1,9})([.)])/, '$1\\$2');

/** A URL inside `(…)`: the characters that would end it or break it, percent-encoded. */
export const urlPart = (url: string) =>
  url.replace(
    /[\s()<>]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );

/** The longest run of `char` in `text`. */
function longestRun(text: string, char: string): number {
  let most = 0;
  let run = 0;
  for (const c of text) {
    run = c === char ? run + 1 : 0;
    most = Math.max(most, run);
  }
  return most;
}

/** Code in a fence longer than any run of backticks it holds, with its language. */
export function fenced(code: string, language?: string): string {
  const fence = '`'.repeat(Math.max(3, longestRun(code, '`') + 1));
  const text = code.replace(CONTROL, '').replace(/\r\n?/g, '\n');
  return `${fence}${language ?? ''}\n${text}${text.endsWith('\n') || !text ? '' : '\n'}${fence}`;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

const CODE_SPAN = /(`+)[^`\n]*?\1/g;
const LINK = /\[([^[\]\n]{1,500})\]\(([^()\s]{1,2000})\)/g;

/** The entities a viewer decodes into a scheme's letters or colon; a tab or line break, dropped. */
const ENTITY = /&#(\d{1,7});?|&#x([0-9a-f]{1,6});?|&(colon|tab|newline);/gi;
const NAMED: Readonly<Record<string, string>> = { colon: ':', tab: '', newline: '' };
const decoded = (text: string) =>
  text.replace(ENTITY, (_, dec: string | undefined, hex: string, name: string | undefined) =>
    name
      ? (NAMED[name.toLowerCase()] as string)
      : String.fromCodePoint(Number(dec ?? `0x${hex}`) % 0x110000),
  );

/**
 * A script or data scheme anywhere, as a code span: a viewer shows `javascript:` as text, and as a
 * link target (in parentheses, or a reference definition) it no longer starts with a scheme. A
 * backslash before the colon wouldn't do: a link target unescapes it.
 */
const SCHEME = /\b(javascript|vbscript|data)\s*:/gi;

/**
 * Text outside code as the page shows it: entities decoded, raw HTML as text, no image, a dropped
 * link as its words, a script scheme as code.
 */
const outside = (text: string) =>
  decoded(text)
    .replace(/</g, '\\<')
    .replace(/!(?=\[)/g, '\\!')
    .replace(LINK, (whole, label: string, target: string) => (safeHref(target) ? whole : label))
    .replace(SCHEME, (_, scheme: string) => `\`${scheme}:\``);

/** A line of rich text outside a fence: its code spans as written, the rest as the page shows it. */
function shown(line: string): string {
  let out = '';
  let at = 0;
  for (const span of line.matchAll(CODE_SPAN)) {
    out += outside(line.slice(at, span.index)) + span[0];
    at = span.index + span[0].length;
  }
  return out + outside(line.slice(at));
}

/** Rich text as its page shows it, line endings made plain, and a fence it leaves open closed. */
export function rich(text: string): string {
  const lines = text.replace(CONTROL, '').replace(/\r\n?/g, '\n').trim().split('\n');
  let open: string | null = null;
  const out = lines.map((line) => {
    const fence = FENCE.exec(line)?.[1];
    if (!fence) return open === null ? shown(line) : line;
    if (open === null) open = fence;
    else if (
      fence[0] === open[0] &&
      fence.length >= open.length &&
      !line.trim().slice(fence.length)
    )
      open = null;
    return line;
  });
  return open === null ? out.join('\n') : [...out, open].join('\n');
}

/** Each line of `text` led by `first` on the first line and `rest` on the others (empty kept bare). */
function indent(text: string, first: string, rest: string): string {
  return text
    .split('\n')
    .map((line, i) => {
      const lead = i === 0 ? first : rest;
      return line ? `${lead}${line}` : lead.trimEnd();
    })
    .join('\n');
}

const heading = (level: number, text: string) =>
  `${'#'.repeat(Math.min(Math.max(level, 1), 6))} ${plain(text)}`;

type Settings = Record<string, unknown>;
type Items = Settings[];
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const list = (v: unknown): Items => (Array.isArray(v) ? (v as Items) : []);

/** The Markdown of one block, given the level its own headings take; null to leave it out. */
type Converter = (s: Settings, level: number, c: MarkdownContext) => string | null;

function image(s: Settings, c: MarkdownContext): string | null {
  const url = c.mediaUrl(str(s.uploadId));
  if (!url) return null;
  const picture = `![${plain(str(s.alt))}](${urlPart(url)})`;
  return s.caption ? `${picture}\n\n*${plain(str(s.caption))}*` : picture;
}

/** Headed sections: each item's title as a heading, then its text. */
const sections = (items: Items, level: number, title: string, text: (i: Settings) => string) =>
  items
    .map((i) => [heading(level, str(i[title])), text(i)].filter(Boolean).join('\n\n'))
    .join('\n\n');

const CONVERTERS: Record<string, Converter> = {
  paragraph: (s) => rich(str(s.text)) || null,
  heading: (s) => heading(Number(s.level) || 2, str(s.text)),
  image: (s, _l, c) => image(s, c),
  'docs.image': (s, _l, c) => image(s, c),
  'docs.callout': (s, _l, c) => {
    const text = rich(str(s.text));
    return indent(`**${plain(c.label(str(s.tone)))}**${text ? `\n\n${text}` : ''}`, '> ', '> ');
  },
  'docs.steps': (s) =>
    list(s.steps)
      .map((step, i) => {
        const lead = `${i + 1}. `;
        const text = rich(str(step.text));
        const item = `**${plain(str(step.title))}**${text ? `\n\n${text}` : ''}`;
        return indent(item, lead, ' '.repeat(lead.length));
      })
      .join('\n\n'),
  'docs.tabs': (s, level) => {
    const title = s.title ? `**${plain(str(s.title))}**\n\n` : '';
    return title + sections(list(s.tabs), level, 'label', (t) => rich(str(t.text)));
  },
  'docs.accordion': (s, level) => sections(list(s.items), level, 'title', (i) => rich(str(i.text))),
  'docs.code_group': (s) => {
    const title = s.title ? `**${plain(str(s.title))}**\n\n` : '';
    const files = list(s.files).map((f) => {
      const language = /^[a-z0-9+#-]{1,30}$/.test(str(f.language)) ? str(f.language) : undefined;
      return `${plainLine(str(f.label))}\n\n${fenced(str(f.code), language)}`;
    });
    return title + files.join('\n\n');
  },
  'docs.cards': (s) =>
    list(s.cards)
      .map((card) => {
        const title = plain(str(card.title));
        const named = card.href ? `[${title}](${urlPart(str(card.href))})` : `**${title}**`;
        const text = plain(str(card.text));
        return `- ${named}${text ? `: ${text}` : ''}`;
      })
      .join('\n'),
};

/** The block types this writes, each at its version: any other renders as nothing. */
export const MARKDOWN_VERSIONS: Readonly<Record<string, number>> = Object.fromEntries(
  Object.keys(CONVERTERS).map((type) => [type, 1]),
);

/** A doc as one Markdown document, ending with a line break. */
export function docMarkdown(doc: MarkdownDoc, context: MarkdownContext): string {
  const out = [heading(1, doc.title)];
  if (doc.summary?.trim()) out.push(plainLine(doc.summary));
  let level = 2;
  for (const block of doc.body) {
    const convert = CONVERTERS[block.type];
    if (!convert || MARKDOWN_VERSIONS[block.type] !== block.version) continue;
    const settings = (block.settings ?? {}) as Settings;
    const text = convert(settings, Math.min(level + 1, 6), context);
    if (block.type === 'heading') level = Number(settings.level) || 2;
    if (text?.trim()) out.push(text);
  }
  return `${out.join('\n\n')}\n`;
}
