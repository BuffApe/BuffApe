import { type AgentId, type StudioState, WORK, type Work } from '@buffcore/contracts/workbench';
import { createI18n, type T } from '@buffcore/i18n';
import { studioEnglish } from '../studio/i18n/english.ts';
import type { AgentRow, RoleRow } from '../studio/loop/types.ts';
import type { AgentCard } from '../studio/types.ts';

const names = {
  claude: ['Claude Code', 'Anthropic'],
  codex: ['Codex', 'OpenAI'],
  opencode: ['OpenCode', 'Anomaly'],
  antigravity: ['Antigravity', 'Google'],
  cursor: ['Cursor', 'Anysphere'],
  muse: ['Muse', 'Meta'],
  grok: ['Grok', 'xAI'],
} as const;

export const agentName = (id: keyof typeof names) => names[id][0];
export const agentT: T = (key, values) => words.t('en', key, values);
const words = createI18n({ catalogs: [{ en: studioEnglish }] });

export function agentRows(state: StudioState): AgentRow[] {
  const file = state.agents.file;
  return state.agents.found.map(({ id, state }) => ({
    id,
    name: agentName(id),
    by: names[id][1],
    state,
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
