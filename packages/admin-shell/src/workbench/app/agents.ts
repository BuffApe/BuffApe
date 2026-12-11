import {
  AGENT_TABLE,
  type AgentId,
  agentRow,
  type StudioState,
  WORK,
  type Work,
} from '@buffcore/contracts/workbench';
import { createI18n, type T } from '@buffcore/i18n';
import { studioEnglish } from '../studio/i18n/english.ts';
import { agentFenced, agentLabel as testedLabel } from '../studio/loop/agent-setup.ts';
import type { AgentRow, RoleRow } from '../studio/loop/types.ts';
import type { AgentCard } from '../studio/types.ts';

export const agentName = (id: AgentId) => agentRow(id).name;
/** A recorded agent's display name; an id the studio does not know shows as recorded. */
export const agentLabel = (id: string) => AGENT_TABLE.find((row) => row.id === id)?.name ?? id;
export const agentT: T = (key, values) => words.t('en', key, values);
const words = createI18n({ catalogs: [{ en: studioEnglish }] });

/** The three direct agents, always listed first as Claude Code, Codex, OpenCode (the table
 * keeps Codex first); the others only once the person added them. */
const FIRST: readonly AgentId[] = ['claude', 'codex', 'opencode'];
export const DIRECT: readonly AgentId[] = AGENT_TABLE.filter((r) => r.path === 'direct')
  .map((r) => r.id)
  .sort((a, b) => FIRST.indexOf(a) - FIRST.indexOf(b));

/** The three direct agents, found or not; then the added ones; then the default. */
function listed(state: StudioState): AgentId[] {
  const file = state.agents.file;
  return [...new Set<AgentId>([...DIRECT, ...(file?.added ?? []), file?.default ?? 'claude'])];
}

export function agentRows(state: StudioState): AgentRow[] {
  const file = state.agents.file;
  return listed(state).map((id) => ({
    id,
    name: agentName(id),
    by: agentRow(id).by,
    state: state.agents.found.find((a) => a.id === id)?.state ?? 'missing',
    label: testedLabel(agentRow(id)),
    unfenced: !agentFenced(agentRow(id)),
    asks: agentRow(id).asks,
    ...(file?.added?.includes(id) && !DIRECT.includes(id) ? { added: true } : {}),
    ...(id === (file?.default ?? 'claude')
      ? { job: 'default' as const }
      : id === file?.work.coding
        ? { job: 'codes' as const }
        : {}),
  }));
}

export function roleRows(state: StudioState): RoleRow[] {
  return [{ id: 'loop' }, ...WORK.map((id) => ({ id, who: state.agents.file?.work[id] }))];
}

function footAgent(state: StudioState, id: AgentId, t: T): string {
  const name = agentName(id);
  return state.agents.found.some((agent) => agent.id === id && agent.state === 'setup')
    ? t('studio.loop.agents.setupFirst', { name })
    : name;
}

export function footLine(state: StudioState, t: T = agentT): AgentCard {
  const file = state.agents.file;
  const def = file?.default ?? 'claude';
  const coding = footAgent(state, workingAgent(state, 'coding'), t);
  const validation = footAgent(state, workingAgent(state, 'validation'), t);
  return {
    name: footAgent(state, def, t),
    line: `${coding} · ${t('studio.loop.role.coding')} · ${validation} · ${t('studio.loop.role.validation')}`,
    busy: state.chats?.some((chat) => chat.state === 'running'),
  };
}

/** Presentation of the effective assignment; dispatch remains the chat engine's job. */
export function workingAgent(state: StudioState, work: Work): AgentId {
  const file = state.agents.file;
  const def = file?.default ?? 'claude';
  const asked = file?.work[work] ?? def;
  return state.agents.found.some((a) => a.id === asked && a.state === 'ready') ? asked : def;
}
