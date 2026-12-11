// AC5's sample: the Agents page on one computer, from the agent table. The three
// direct agents (one signed out) and three the person added (Gemini CLI shown as tested by us, for
// the drawing; Qwen Code too old; Goose not installed). Sample data only; the table itself is the
// contracts' data.
import { AGENT_TABLE, type AgentId, type StudioState } from '@buffcore/contracts/workbench';
import { agentRows } from '../../../packages/admin-shell/src/workbench/app/agents.ts';
import {
  type AgentOs,
  agentLabel,
  agentSetup,
} from '../../../packages/admin-shell/src/workbench/studio/loop/agent-setup.ts';
import type { AgentRow } from '../../../packages/admin-shell/src/workbench/studio/loop/types.ts';
import { polishState } from './studio-polish-data.ts';

/** The sheet a scene opens: an npm install, an install from the docs, Kiro on Windows, an update. */
export type AcpSheet = 'cline' | 'goose' | 'kiro' | 'qwen';

const FOUND: Partial<Record<AgentId, 'ready' | 'signin' | 'old'>> = {
  claude: 'ready',
  codex: 'ready',
  opencode: 'signin',
  gemini: 'ready',
  amp: 'ready',
  qwen: 'old',
};

export function acpState(added: readonly AgentId[] = ['gemini', 'qwen', 'goose']): StudioState {
  const base = polishState('agents');
  return {
    ...base,
    agents: {
      file: { default: 'claude', work: { coding: 'codex' }, level: 'review', added: [...added] },
      found: AGENT_TABLE.map(({ id }) => ({ id, state: FOUND[id] ?? 'missing' })),
    },
  };
}

const row = (id: AgentId) => AGENT_TABLE.find((a) => a.id === id) as (typeof AGENT_TABLE)[number];

/** The page's rows, as the served studio would make them, with the sample's one tested ACP agent. */
export function acpRows(os?: AgentOs, added?: readonly AgentId[]): AgentRow[] {
  return agentRows(acpState(added)).map((a) => ({
    ...a,
    ...(a.id === 'gemini' ? { label: 'tested' as const } : {}),
    setup: agentSetup(row(a.id as AgentId), os),
  }));
}

/** The row a sheet opens for, as it would be once the person added it. */
export function acpSheetRow(id: AcpSheet, os?: AgentOs): AgentRow {
  const r = row(id);
  return {
    id,
    name: r.name,
    by: r.by,
    state: FOUND[id] ?? 'missing',
    label: agentLabel(r),
    asks: r.asks,
    added: true,
    setup: agentSetup(r, os),
  };
}

export const SHEET_NEED = {
  cline: 'missing',
  goose: 'missing',
  kiro: 'missing',
  qwen: 'old',
} as const;
