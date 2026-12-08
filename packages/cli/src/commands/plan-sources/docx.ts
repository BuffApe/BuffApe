// A Word file's words as Markdown, so any agent can read a `.docx` (`<name>.docx.md` beside it).
// Headings, list items, paragraphs and tables' cells as lines: enough to plan from, not a layout.
// One forward pass with indexOf over each paragraph's own slice (no backtracking pattern, no
// search past it), so hostile XML costs linear time; an unclosed tag ends the text there.
import { readZipEntry } from './zip.ts';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes('&')) return text;
  // Bounded lengths: each `&` looks at most a few characters ahead.
  return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{1,8});/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name] ?? whole;
    const code =
      name[1]?.toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** The words of one paragraph's XML. */
function paragraphText(p: string): string {
  let text = '';
  let at = p.indexOf('<w:');
  while (at >= 0) {
    let stop = at + 3;
    while (stop < p.length && /[a-zA-Z]/.test(p[stop] as string)) stop++;
    const name = p.slice(at + 3, stop);
    const close = p.indexOf('>', stop);
    if (close < 0) break;
    if (name === 'tab') text += '\t';
    else if (name === 'br' || name === 'cr') text += '\n';
    else if (name === 't' && p[close - 1] !== '/') {
      const end = p.indexOf('</w:t>', close);
      text += decode(p.slice(close + 1, end < 0 ? p.length : end));
      if (end < 0) break;
      at = p.indexOf('<w:', end + 6);
      continue;
    }
    at = p.indexOf('<w:', close + 1);
  }
  return text;
}

function prefix(p: string): string {
  const style = p.indexOf('<w:pStyle');
  if (style >= 0) {
    const value = p.indexOf('w:val="', style);
    const quote = value < 0 ? -1 : p.indexOf('"', value + 7);
    const name = quote < 0 ? '' : p.slice(value + 7, quote).replace(/\s/g, '');
    const heading = /^heading(\d)$/i.exec(name);
    if (heading) return `${'#'.repeat(Math.min(6, Math.max(1, Number(heading[1]))))} `;
    if (/^title$/i.test(name)) return '# ';
  }
  return p.includes('<w:numPr') ? '- ' : '';
}

/** Where the next paragraph starts (`<w:p>` or `<w:p …>`, not `<w:pPr>`), or -1. */
function nextParagraph(xml: string, from: number): number {
  let at = xml.indexOf('<w:p', from);
  while (at >= 0 && !/[\s>/]/.test(xml[at + 4] ?? '')) at = xml.indexOf('<w:p', at + 4);
  return at;
}

/** The words of `word/document.xml` as Markdown. */
export function documentMarkdown(xml: string): string {
  const lines: string[] = [];
  let at = nextParagraph(xml, 0);
  while (at >= 0) {
    const close = xml.indexOf('</w:p>', at);
    const p = xml.slice(at, close < 0 ? xml.length : close);
    const text = paragraphText(p).trim();
    if (text) lines.push(`${prefix(p)}${text}`);
    if (close < 0) break;
    at = nextParagraph(xml, close + 6);
  }
  return `${lines.join('\n\n')}\n`;
}

/** The document's Markdown, or undefined when the file is not a Word document. */
export function docxMarkdown(
  docx: Buffer,
  maxXmlBytes: number,
  read: (bytes: number) => void = () => {},
): string | undefined {
  const raw = readZipEntry(docx, 'word/document.xml', maxXmlBytes);
  if (raw === undefined) return undefined;
  read(raw.length);
  return documentMarkdown(raw.toString('utf8'));
}
