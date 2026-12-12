// A small, safe Markdown subset for a paragraph block's text (the repo has no Markdown renderer
// yet; the contracts' dependency choice may replace this one): paragraphs and line breaks, lists,
// fenced code, inline code, strong, emphasis and links. Everything is escaped first, so raw HTML
// in content shows as text, and a link keeps only an `http`, `https` or relative target. Every
// pattern is linear or bounded (a label at most 500 characters, a target 2,000, a mark 2,000), so
// a paragraph at its largest renders quickly whatever it holds.
import { escapeHtml, type Html, safeHref, trusted } from './html.ts';

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are dropped from content
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** A placeholder for a code span or a link while marks are applied; content can't hold it. */
const HOLD = '\u0000';
const HELD = new RegExp(`${HOLD}(\\d+)${HOLD}`, 'g');
const CODE = /`([^`\n]{1,2000})`/g;
const LINK = /\[([^[\]\n]{1,500})\]\(([^()\s]{1,2000})\)/g;

/** Inline marks on one block of text. */
export function inline(source: string): string {
  const held: string[] = [];
  const hold = (markup: string) => `${HOLD}${held.push(markup) - 1}${HOLD}`;
  let text = source.replace(CONTROL, '');
  text = text.replace(CODE, (_, code: string) => hold(`<code>${escapeHtml(code)}</code>`));
  text = text.replace(LINK, (_, label: string, target: string) => {
    const href = safeHref(target);
    const shown = marks(escapeHtml(label));
    return hold(href ? `<a href="${escapeHtml(href)}">${shown}</a>` : shown);
  });
  // A held link may hold a code span: each placeholder becomes its markup, itself unheld.
  const unhold = (markup: string): string =>
    markup.replace(HELD, (_, n: string) => unhold(held[Number(n)] as string));
  return unhold(marks(escapeHtml(text)));
}

/** Strong and emphasis on text already escaped. */
function marks(text: string): string {
  return text
    .replace(/\*\*(?=\S)([^*]{1,2000}?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*]{1,2000}?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?=\S)([^_]{1,2000}?)_(?!\w)/g, '$1<em>$2</em>');
}

/** A list item: up to three spaces, a marker and a space; the rest of the line is its text. */
const LIST_ITEM = /^[ \t]{0,3}(?:[-*+]|(\d{1,9})[.)])[ \t]([\s\S]*)$/;
/** A fence: three backticks and the rest of the line, its language checked apart. */
const FENCE_OPEN = /^[ \t]{0,3}```([^`]*)$/;
const FENCE_CLOSE = /^[ \t]{0,3}```[ \t]*$/;
const LANGUAGE = /^[a-z0-9+#-]{1,30}$/i;

function list(lines: readonly string[]): string {
  const ordered = Boolean((LIST_ITEM.exec(lines[0] as string) as RegExpExecArray)[1]);
  const items = lines.map(
    (line) => `<li>${inline(((LIST_ITEM.exec(line) as RegExpExecArray)[2] as string).trim())}</li>`,
  );
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.join('')}</${tag}>`;
}

function code(fence: { language: string; lines: string[] }): string {
  const language = fence.language
    ? ` data-language="${escapeHtml(fence.language.toLowerCase())}"`
    : '';
  return `<pre${language}><code>${escapeHtml(fence.lines.join('\n').replace(CONTROL, ''))}</code></pre>`;
}

/** Markdown as HTML: blocks split on blank lines; a fence keeps its lines as code to its end. */
export function markdown(source: string): Html {
  const out: string[] = [];
  let block: string[] = [];
  let fence: { language: string; lines: string[] } | null = null;
  const flush = () => {
    if (!block.length) return;
    if (block.every((line) => LIST_ITEM.test(line))) out.push(list(block));
    else out.push(`<p>${block.map((line) => inline(line.trim())).join('<br>')}</p>`);
    block = [];
  };
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      if (FENCE_CLOSE.test(line)) {
        out.push(code(fence));
        fence = null;
      } else fence.lines.push(line);
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      flush();
      const language = (open[1] as string).trim();
      fence = { language: LANGUAGE.test(language) ? language : '', lines: [] };
    } else if (line.trim() === '') flush();
    else block.push(line);
  }
  if (fence) out.push(code(fence));
  flush();
  return trusted(out.join('\n'));
}
