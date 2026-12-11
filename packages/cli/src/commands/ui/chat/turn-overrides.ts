import {
  type AgentChoice,
  type AgentId,
  agentEffortSchema,
  agentModelSchema,
  type FoundAgent,
} from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { agentName } from '../../agent-names.ts';
import { AGENT_DEFS } from './defs.ts';
import { en } from './turn-overrides.en.ts';
import { es } from './turn-overrides.es.ts';

export type AgentOverrides = Partial<Pick<AgentChoice, 'model' | 'effort'>>;
const messages = createI18n({ catalogs: [{ en, es }] });
const t = (key: string, values?: Record<string, string>) =>
  messages.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      messages.locales,
    ),
    key,
    values,
  );

export function modelTakeoverNotice(agent: AgentId, asked: AgentId | undefined): string {
  return asked
    ? t('overrides.takeoverModel', { asked: agentName(asked), agent: agentName(agent) })
    : t('overrides.modelUnavailable', { agent: agentName(agent) });
}

/** Discovery already captured the version; no additional CLI probe is needed. */
export function codexRefusesMax(version: string | undefined): boolean {
  const parts = version?.split('.').map(Number);
  // Audit-reported cutoff, not the first confirmed supported version (MF1).
  return parts?.[0] === 0 && (parts[1] ?? 0) < 167;
}

export function unsupportedEffort(
  id: AgentId,
  effort: AgentChoice['effort'] | undefined,
  found: readonly FoundAgent[],
): string | undefined {
  const version = found.find((agent) => agent.id === id)?.version;
  if (id === 'codex' && effort === 'max' && codexRefusesMax(version))
    return t('overrides.codexMax');
}

const claudeAliases = new Set(['sonnet', 'opus', 'haiku', 'opusplan']);
const knownModels: Partial<Record<AgentId, ReadonlySet<string>>> = {
  claude: new Set([...claudeAliases, 'claude-sonnet-5-5', 'claude-haiku-5-5']),
  codex: new Set(['gpt-6.1-sol']),
};

/** Explicit settings can use custom identifiers; inherited settings require a known model. */
export function modelForAgent(id: AgentId, model = 'auto', inherited = false): string {
  if (!AGENT_DEFS.find((def) => def.id === id)?.turn?.model) return 'auto';
  const name = model.toLowerCase();
  if (knownModels[id]?.has(name)) return model;
  if (inherited) return 'auto';
  const claude = claudeAliases.has(name) || /(?:^|[/:.])claude(?:[-:]|$)/.test(name);
  const codex = /(?:^|[/:])(?:gpt-[\w.-]+|o[1-9](?:-[\w.-]+)?|codex(?:-[\w.-]+)?)(?:[:]|$)/.test(
    name,
  );
  return (id === 'codex' && claude) || (id === 'claude' && codex) ? 'auto' : model;
}

/** Auto adds no runtime flag; per-task choices travel in the turn instructions. */
export function turnOverrides(id: AgentId, overrides: AgentOverrides = {}) {
  const requested = agentModelSchema.parse(overrides.model ?? 'auto');
  const model = modelForAgent(id, requested);
  const effort = agentEffortSchema.parse(overrides.effort ?? 'auto');
  const turn = AGENT_DEFS.find((def) => def.id === id)?.turn;
  const args: string[] = [];
  if (model !== 'auto' && turn?.model) args.push(turn.model, model);
  if (effort !== 'auto' && turn?.effort)
    args.push(turn.effort, turn.effort === '-c' ? `model_reasoning_effort="${effort}"` : effort);
  const noModel = model !== requested;
  const noEffort = effort !== 'auto' && !turn?.effort;
  const notice =
    noModel || noEffort
      ? t(noModel && noEffort ? 'overrides.both' : noModel ? 'overrides.model' : 'overrides.effort')
      : '';
  return { args, notice };
}

/** The existing Windows shim launcher quotes only these schema-checked override values. */
export function isOverrideArgument(previous: string | undefined, value: string): boolean {
  if (previous === '--model' || previous === '-m') return agentModelSchema.safeParse(value).success;
  if (previous !== '-c') return false;
  const effort = /^model_reasoning_effort="([^"]*)"$/.exec(value)?.[1];
  return effort !== undefined && effort !== 'auto' && agentEffortSchema.safeParse(effort).success;
}
