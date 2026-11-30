export type Block =
  | { kind: 'paragraph' | 'literal' | 'code' | 'ul' | 'ol'; lines: string[] }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] };
const whitespace = (char: string) => char !== '' && char.trim() === '';

function listItem(line: string): { kind: 'ul' | 'ol'; text: string } | undefined {
  const text = line.trimStart();
  let at = 0;
  const kind = text[0] === '-' || text[0] === '*' ? 'ul' : 'ol';
  if (kind === 'ul') at++;
  else {
    while (text[at] && (text[at] ?? '') >= '0' && (text[at] ?? '') <= '9') at++;
    if (at === 0 || text[at++] !== '.') return;
  }
  if (!whitespace(text[at] ?? '')) return;
  while (whitespace(text[at] ?? '')) at++;
  const content = text.slice(at);
  if (content && !/[\r\u2028\u2029]/.test(content)) return { kind, text: content };
}
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((s) => s.trim());
const tableLine = (line: string) => line.includes('|');

function heading(line: string): Extract<Block, { kind: 'heading' }> | undefined {
  let level = 0;
  while (line[level] === '#') level++;
  if (level === 0 || level > 6 || !whitespace(line[level] ?? '')) return;
  let start = level;
  while (whitespace(line[start] ?? '')) start++;
  let end = line.trimEnd().length;
  let hashes = end;
  while (hashes > start && line[hashes - 1] === '#') hashes--;
  if (hashes > start && hashes < end && whitespace(line[hashes - 1] ?? '')) {
    end = hashes;
    while (end > start && whitespace(line[end - 1] ?? '')) end--;
  }
  const text = line.slice(start, end);
  if (text && !/[\r\u2028\u2029]/.test(text)) return { kind: 'heading', level, text };
}

type TableBudget = { tables: number; cells: number };

/** Count the entire candidate before padding; rejected tables keep their literal source. */
function table(
  lines: string[],
  start: number,
  budget: TableBudget,
): { block: Block; end: number } | undefined {
  const line = lines[start] ?? '';
  if (!tableLine(line)) return;
  const header = cells(line);
  const separator = cells(lines[start + 1] ?? '');
  if (separator.length !== header.length || !separator.every((s) => /^:?-{3,}:?$/.test(s))) return;
  let end = start + 2;
  while (end < lines.length && tableLine(lines[end] ?? '') && !/^\s*```/.test(lines[end] ?? ''))
    end++;
  const rowCount = end - start - 2;
  const plain = () => ({
    block: { kind: 'literal', lines: lines.slice(start, end) } as Block,
    end,
  });
  // The 2,000-cell budget includes the header and every cell that padding would create.
  const cellCount = header.length * (rowCount + 1);
  if (header.length > 20 || rowCount > 200 || cellCount > 2000) return plain();
  if (budget.tables >= 40 || budget.cells + cellCount > 3000) return plain();
  const rows = lines.slice(start + 2, end).map(cells);
  if (rows.some((row) => row.length > header.length)) return plain();
  budget.tables++;
  budget.cells += cellCount;
  return {
    block: { kind: 'table', header, rows: rows.map((row) => header.map((_, n) => row[n] ?? '')) },
    end,
  };
}

/** The panel subset: ATX headings and simple pipe tables, with fenced code kept literal. */
export function blocks(text: string): Block[] {
  const result: Block[] = [];
  const budget: TableBudget = { tables: 0, cells: 0 };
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
    const title = heading(line);
    if (title) {
      result.push(title);
      current = undefined;
      continue;
    }
    const candidate = table(lines, at, budget);
    if (candidate) {
      result.push(candidate.block);
      at = candidate.end - 1;
      current = undefined;
      continue;
    }
    const item = listItem(line);
    const kind = item?.kind ?? 'paragraph';
    if (current?.kind !== kind) {
      current = { kind, lines: [] };
      result.push(current);
    }
    current.lines.push(item?.text ?? line);
  }
  return result;
}
