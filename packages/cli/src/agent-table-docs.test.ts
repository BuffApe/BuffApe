// docs/BUILD_WITH_YOUR_AGENT.md holds the agent table exactly as the generator renders it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AGENT_TABLE, type AgentTableRow } from '@buffcore/contracts/workbench';
import { describe, expect, it } from 'vitest';
import {
  agentTableBlock,
  agentTableMarkdown,
  currentBlock,
  TABLE_END,
  TABLE_PAGE,
  TABLE_START,
  withBlock,
} from './commands/agents/table-docs.ts';

const page = readFileSync(
  fileURLToPath(new URL(`../../../${TABLE_PAGE}`, import.meta.url)),
  'utf8',
);
const rows = AGENT_TABLE as readonly AgentTableRow[];

describe('the agent table in the docs', () => {
  it('equals the generator output (refresh: pnpm --filter @buffcore/cli docs:agents)', () => {
    const expected = agentTableBlock();
    if (currentBlock(page) !== expected) {
      throw new Error(`${TABLE_PAGE} is out of date. Expected block:\n${expected}`);
    }
  });

  it('changes when a row changes', () => {
    const changed = rows.map((row, i) => (i === 3 ? { ...row, bin: `${row.bin}-next` } : row));
    expect(agentTableBlock(changed)).not.toBe(currentBlock(page));
    const tested = rows.map((row, i) => (i === 3 ? { ...row, tested: '2027-01-01' } : row));
    expect(agentTableBlock(tested)).not.toBe(currentBlock(page));
  });

  it('lists every agent with its label, escapes pipes and names a missing Windows build', () => {
    const table = agentTableMarkdown(rows);
    expect(table.split('\n')).toHaveLength(rows.length + 2);
    expect(table).toContain('| Claude Code (Anthropic) |');
    expect(table).toContain('Works over ACP, not tested by us');
    expect(table).toContain('| Not tested by us |');
    expect(table).toMatch(/Tested by us \(\d{4}-\d{2}-\d{2}\)/);
    expect(table).toContain('install.sh \\| bash');
    expect(table).toContain('no Windows build');
    expect(table).toContain('| Asks before acting |');
    expect(table).toContain('Mostly (known gaps)');
  });

  it('starts an ACP server with no arguments from the studio only', () => {
    const acp = rows.find((row) => (row.acp?.length ?? 0) > 0) as AgentTableRow;
    const direct = rows.find((row) => row.acp === undefined) as AgentTableRow;
    const startCell = (row: AgentTableRow) =>
      agentTableMarkdown([{ ...row, signIn: null, install: null }])
        .split('\n')[2]
        ?.split(' | ')[3];
    expect(startCell({ ...acp, acp: [] })).toBe('From the studio only');
    expect(startCell(acp)).toBe(`\`${acp.bin}\``);
    expect(startCell(direct)).toBe(`\`${direct.bin}\``);
  });

  it('says a community adapter is one, with its docs link', () => {
    const amp = rows.find((row) => row.id === 'amp') as AgentTableRow;
    expect(amp.adapter).toBe('community');
    const cell = (row: AgentTableRow, compact = false) =>
      agentTableMarkdown([row], { compact }).split('\n')[2]?.split(' | ')[1];
    expect(cell(amp)).toBe(`Community adapter: [see its docs](${amp.docs})`);
    expect(cell(amp, true)).toBe(`[community adapter](${amp.docs})`);
    expect(cell({ ...amp, adapter: undefined, install: null })).toBe(`[see its docs](${amp.docs})`);
  });

  it('has a compact form with a short mark', () => {
    const compact = agentTableMarkdown(rows, { compact: true });
    expect(compact).toContain('| Agent | Install | Sign in | Start | Tested |');
    expect(compact).toContain('| Claude Code |');
    expect(compact).not.toContain('Works over ACP');
    expect(compact).not.toContain('Asks before acting');
  });

  it('replaces only the block, and refuses a page without markers', () => {
    const before = `intro\n${TABLE_START}\nold\n${TABLE_END}\nafter $& $1`;
    expect(withBlock(before, 'NEW')).toBe('intro\nNEW\nafter $& $1');
    expect(() => withBlock('no markers', 'NEW')).toThrow(TABLE_START);
  });
});
