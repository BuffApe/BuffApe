import type { SavedBlock } from '@buffcore/contracts/content';
import { badFile } from './errors.ts';

/**
 * A body of blocks as Markdown, and back. A block with a Markdown form is written in it: a
 * paragraph as its text, a heading as `## text` (levels 2 to 4, its ID as `{#id}`), an image as
 * `![alt](upload:<id>)`. Every other block, and any block whose Markdown wouldn't read back as
 * exactly the same block, is a fenced `block` with its JSON on one line, so every body round-trips.
 * Reading goes line by line with plain string tests: no pattern can backtrack.
 */

const OPEN = '```block';
const CLOSE = '```';
const BLOCK_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const UPLOAD = '](upload:';

/** Canonical JSON: keys sorted, so two equal values give the same text. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

/** A `## text {#id}` line as a heading block, or null. */
function heading(line: string): SavedBlock | null {
  let level = 0;
  while (line[level] === '#') level++;
  if (level < 2 || level > 4 || line[level] !== ' ') return null;
  let text = line.slice(level + 1);
  const at = text.lastIndexOf(' {#');
  const id = at >= 0 && text.endsWith('}') ? text.slice(at + 3, -1) : '';
  if (BLOCK_ID.test(id)) text = text.slice(0, at);
  return {
    type: 'heading',
    version: 1,
    ...(BLOCK_ID.test(id) ? { id } : {}),
    settings: { level, text },
  };
}

/** A `![alt](upload:<id>)` line as an image block, or null. */
function image(line: string): SavedBlock | null {
  const at = line.indexOf(UPLOAD);
  if (!line.startsWith('![') || at < 2 || !line.endsWith(')')) return null;
  const settings = { uploadId: line.slice(at + UPLOAD.length, -1), alt: line.slice(2, at) };
  return { type: 'image', version: 1, settings };
}

/** A fenced block's JSON, or the refusal naming its line. */
function fenced(json: string, line: number): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw badFile(line);
  }
}

/**
 * Markdown as a body's blocks, unchecked: the save checks them as any edit's. A blank line ends a
 * paragraph; a heading, an image or a fence also starts a new block. An unclosed fence or JSON
 * that can't be read is refused, naming its line (from 1, counted in `text`).
 */
export function readBody(text: string, firstLine = 1): unknown[] {
  const lines = text.split('\n');
  const blocks: unknown[] = [];
  let paragraph: string[] = [];
  const end = () => {
    if (paragraph.length)
      blocks.push({ type: 'paragraph', version: 1, settings: { text: paragraph.join('\n') } });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (line === OPEN) {
      end();
      const close = lines.indexOf(CLOSE, i + 1);
      if (close < 0) throw badFile(firstLine + i);
      blocks.push(fenced(lines.slice(i + 1, close).join('\n'), firstLine + i));
      i = close;
      continue;
    }
    const block = line.trim() === '' ? null : (heading(line) ?? image(line));
    if (block || line.trim() === '') end();
    if (block) blocks.push(block);
    else if (line.trim() !== '') paragraph.push(line);
  }
  end();
  return blocks;
}

/** A block's Markdown form, when it has one. */
function plain(block: SavedBlock): string | null {
  const s = block.settings;
  if (block.version !== 1) return null;
  if (block.type === 'paragraph' && typeof s.text === 'string') return s.text;
  if (block.type === 'heading' && typeof s.text === 'string')
    return `${'#'.repeat(Number(s.level))} ${s.text}${block.id ? ` {#${block.id}}` : ''}`;
  if (block.type === 'image') return `![${String(s.alt)}${UPLOAD}${String(s.uploadId)})`;
  return null;
}

/** Whether Markdown reads back as exactly this one block. */
function readsAs(text: string, block: SavedBlock): boolean {
  try {
    return canonical(readBody(text)) === canonical([block]);
  } catch {
    return false;
  }
}

/** One block as Markdown: its own form when that reads back the same, else fenced JSON. */
function blockText(block: SavedBlock): string {
  const text = plain(block);
  if (text !== null && readsAs(text, block)) return text;
  return `${OPEN}\n${JSON.stringify(block)}\n${CLOSE}`;
}

/** A body as Markdown, its blocks a blank line apart. */
export const writeBody = (body: readonly SavedBlock[]): string => body.map(blockText).join('\n\n');
