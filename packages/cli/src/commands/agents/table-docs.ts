// The agent table in Markdown (docs/BUILD_WITH_YOUR_AGENT.md, the README's Quickstart), a pure
// function of AGENT_TABLE. Commands and names stay as written: never translated.
import { AGENT_TABLE, type AgentTableRow } from '@buffcore/contracts/workbench';

export const TABLE_START = '<!-- ape:agent-table -->';
export const TABLE_END = '<!-- /ape:agent-table -->';
export const TABLE_PAGE = 'docs/BUILD_WITH_YOUR_AGENT.md';

/** A code span that survives a table cell: a pipe would end the cell. */
const code = (text: string): string => `\`${text.replaceAll('|', '\\|')}\``;
const docs = (row: AgentTableRow, words = 'see its docs'): string => `[${words}](${row.docs})`;
const noWindows = (row: AgentTableRow): boolean =>
  row.os !== undefined && !row.os.includes('win32');

function install(row: AgentTableRow, compact: boolean): string {
  if (row.adapter === 'community')
    return compact ? docs(row, 'community adapter') : `Community adapter: ${docs(row)}`;
  const main =
    row.install === null ? docs(row, compact ? 'docs' : 'see its docs') : code(row.install);
  if (compact) return main;
  const parts = [main];
  if (row.installWindows) parts.push(`Windows: ${code(row.installWindows)}`);
  if (noWindows(row)) parts.push('no Windows build');
  return parts.join('<br>');
}

function signIn(row: AgentTableRow, compact: boolean): string {
  if (row.signIn === null) return docs(row, compact ? 'docs' : 'see its docs');
  const { run, type } = row.signIn;
  return type ? `${code(run)}, then ${code(type)}` : code(run);
}

function label(row: AgentTableRow, compact: boolean): string {
  if (row.tested) return compact ? 'Tested' : `Tested by us (${row.tested})`;
  if (compact) return 'Not tested';
  return row.path === 'acp' ? 'Works over ACP, not tested by us' : 'Not tested by us';
}

/** An ACP server started with no arguments is no command a person runs: the studio starts it. */
function start(row: AgentTableRow): string {
  return row.acp?.length === 0 ? 'From the studio only' : code(row.bin);
}

const ASKS: Record<AgentTableRow['asks'], string> = {
  reliably: 'Yes',
  gaps: 'Mostly (known gaps)',
  unreliably: 'Not reliably: added after a warning',
};

/** The table, full for the docs page or compact for the README. */
export function agentTableMarkdown(
  rows: readonly AgentTableRow[] = AGENT_TABLE,
  options: { compact?: boolean } = {},
): string {
  const compact = options.compact === true;
  const head = compact
    ? ['Agent', 'Install', 'Sign in', 'Start', 'Tested']
    : ['Agent', 'Install', 'Sign in', 'Start', 'Asks before acting', 'Label'];
  const lines = [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`];
  for (const row of rows) {
    const agent = compact || row.by === row.name ? row.name : `${row.name} (${row.by})`;
    const cells = [
      agent,
      install(row, compact),
      signIn(row, compact),
      start(row),
      ...(compact ? [] : [ASKS[row.asks]]),
      label(row, compact),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}

/** The block between the markers, with the markers, as the page should hold it. */
export function agentTableBlock(rows: readonly AgentTableRow[] = AGENT_TABLE): string {
  return `${TABLE_START}\n${agentTableMarkdown(rows)}\n${TABLE_END}`;
}

/** The block the page holds now, or null when its markers are missing. */
export function currentBlock(page: string): string | null {
  const start = page.indexOf(TABLE_START);
  const end = page.indexOf(TABLE_END, start);
  if (start < 0 || end < 0) return null;
  return page.slice(start, end + TABLE_END.length);
}

/** The page with its block replaced by `block`. */
export function withBlock(page: string, block: string): string {
  const current = currentBlock(page);
  if (current === null) throw new Error(`${TABLE_PAGE}: missing ${TABLE_START} and ${TABLE_END}`);
  return page.replace(current, () => block);
}
