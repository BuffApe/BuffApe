import { type AgentId, agentEffortSchema, agentModelSchema } from '@buffcore/contracts/workbench';
import { AGENT_DEFS } from './defs.ts';
import { type AgentOverrides, codexRefusesMax } from './turn-overrides.ts';

export type ChoiceReason =
  | 'choices.noFlags'
  | 'choices.versionUnknown'
  | 'choices.modelIdentifiers'
  | 'choices.codexMax'
  | 'choices.invalidModel'
  | 'choices.invalidEffort';

export interface SupportedField {
  values: string[];
  reason?: ChoiceReason;
  omitted: { value: string; reason: ChoiceReason }[];
}

/** Adapter input facts, not a provider catalog. Model candidates must come from the caller. */
export function supportedChoices(id: AgentId, version?: string, models: readonly string[] = []) {
  const turn = AGENT_DEFS.find((def) => def.id === id)?.turn;
  const known = /^\d+\.\d+\.\d+$/.test(version ?? '');
  const model: SupportedField & { identifiers: boolean } = {
    identifiers: !!turn?.model,
    values: turn?.model
      ? [...new Set(models.filter((m) => m !== 'auto' && agentModelSchema.safeParse(m).success))]
      : [],
    reason: !turn?.model ? 'choices.noFlags' : 'choices.modelIdentifiers',
    omitted: [...new Set(models.filter((m) => m !== 'auto'))].flatMap<
      SupportedField['omitted'][number]
    >((value) =>
      !turn?.model
        ? [{ value, reason: 'choices.noFlags' as const }]
        : !agentModelSchema.safeParse(value).success
          ? [{ value, reason: 'choices.invalidModel' as const }]
          : [],
    ),
  };
  const effort: SupportedField = {
    values: turn?.effort ? agentEffortSchema.options.filter((e) => e !== 'auto') : [],
    ...(!turn?.effort ? { reason: 'choices.noFlags' as const } : {}),
    omitted: turn?.effort
      ? []
      : agentEffortSchema.options
          .filter((e) => e !== 'auto')
          .map((value) => ({ value, reason: 'choices.noFlags' as const })),
  };
  if (id === 'codex' && (codexRefusesMax(version) || !known)) {
    effort.values = effort.values.filter((e) => e !== 'max');
    effort.omitted.push({
      value: 'max',
      reason: known ? 'choices.codexMax' : 'choices.versionUnknown',
    });
  }
  return {
    model,
    effort,
    ...(!known && turn ? { reason: 'choices.versionUnknown' as const } : {}),
  };
}

/** Refusal retains the previous effective choice; it never substitutes another fixed value. */
export function acceptChoice(
  id: AgentId,
  version: string | undefined,
  proposed: { model?: unknown; effort?: unknown },
  previous: AgentOverrides,
) {
  const supported = supportedChoices(id, version);
  for (const field of ['model', 'effort'] as const) {
    const value = proposed[field];
    if (value === undefined || value === 'auto') continue;
    const schema = field === 'model' ? agentModelSchema : agentEffortSchema;
    const reason: ChoiceReason | undefined = !schema.safeParse(value).success
      ? field === 'model'
        ? 'choices.invalidModel'
        : 'choices.invalidEffort'
      : supported[field].reason === 'choices.noFlags'
        ? 'choices.noFlags'
        : field === 'effort' && !supported.effort.values.includes(value as string)
          ? supported.effort.omitted.find((item) => item.value === value)?.reason
          : undefined;
    if (reason) return { ok: false as const, choice: previous, field, reason };
  }
  return { ok: true as const, choice: proposed as AgentOverrides };
}
