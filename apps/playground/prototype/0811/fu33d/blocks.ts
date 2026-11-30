export type Block =
  | { kind: 'paragraph' | 'code' | 'ul' | 'ol'; lines: string[] }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] };
const listItem = (line: string) => /^\s*(?:([-*])|\d+\.)\s+(.+)$/.exec(line);
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((s) => s.trim());
const tableLine = (line: string) => line.includes('|');

/** Local drawing only: the existing subset plus ATX headings and simple pipe tables. */
export function blocks(text: string): Block[] {
  const result: Block[] = [];
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  let current: Extract<Block, { lines: string[] }> | undefined;
  let fenced = false;
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? '';
    if (/^\s*```/.test(line)) {
      if (!fenced) {
        current = { kind: 'code', lines: [] };
        result.push(current);
      } else current = undefined;
      fenced = !fenced;
      continue;
    }
    if (fenced) {
      current?.lines.push(line);
      continue;
    }
    if (!line.trim()) {
      current = undefined;
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      result.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' });
      current = undefined;
      continue;
    }
    const separator = cells(lines[at + 1] ?? '');
    const header = cells(line);
    if (
      tableLine(line) &&
      separator.length === header.length &&
      separator.every((s) => /^:?-{3,}:?$/.test(s))
    ) {
      const rows: string[][] = [];
      at++;
      while (
        at + 1 < lines.length &&
        tableLine(lines[at + 1] ?? '') &&
        !/^\s*```/.test(lines[at + 1] ?? '')
      ) {
        at++;
        const row = cells(lines[at] ?? '');
        rows.push(header.map((_, n) => row[n] ?? ''));
      }
      result.push({ kind: 'table', header, rows });
      current = undefined;
      continue;
    }
    const item = listItem(line);
    const kind = item ? (item[1] ? 'ul' : 'ol') : 'paragraph';
    if (current?.kind !== kind) {
      current = { kind, lines: [] };
      result.push(current);
    }
    current.lines.push(item?.[2] ?? line);
  }
  return result;
}
