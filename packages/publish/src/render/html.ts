// HTML as strings, escaped by default: every value put into `html\`…\`` is escaped unless it is
// already `Html` (made by this helper or by `trusted`). Content never reaches the page as raw HTML.

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** A piece of HTML that is already safe to place. */
export interface Html {
  readonly html: string;
}

const isHtml = (value: unknown): value is Html =>
  typeof value === 'object' && value !== null && typeof (value as Html).html === 'string';

/** Text as HTML: `&`, `<`, `>` and both quotes escaped, so it is inert in text and in attributes. */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ESCAPES[c] as string);

/** Markup the renderer itself wrote (never content): placed as it is. */
export const trusted = (markup: string): Html => ({ html: markup });

export const EMPTY: Html = trusted('');

function piece(value: unknown): string {
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map(piece).join('');
  if (isHtml(value)) return value.html;
  return escapeHtml(String(value));
}

/** A template whose values are escaped; arrays are joined, and null, undefined and false are left out. */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0] as string;
  for (let i = 0; i < values.length; i++) out += piece(values[i]) + strings[i + 1];
  return trusted(out);
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
const CONTROL = /[\u0000- \u007f-\u009f]/g;

/**
 * A link target content may use, or null: a path on this site (`/…`, never `//`), a fragment or
 * query, a relative path, or an `http`/`https` URL. Every other scheme (`javascript:`, `data:`,
 * `vbscript:`) is refused, however it is spaced or cased, since a browser drops those characters.
 */
export function safeHref(href: string): string | null {
  const bare = href.replace(CONTROL, '');
  if (!bare) return null;
  if (bare !== href.trim()) return null;
  if (/^\/[/\\]/.test(bare)) return null;
  if (/^[/#?]/.test(bare)) return bare;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(bare)?.[1]?.toLowerCase();
  if (scheme === undefined) return bare.includes('\\') ? null : bare;
  return scheme === 'http' || scheme === 'https' ? bare : null;
}
