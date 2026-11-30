/**
 * Evidence (this turn's own top-level assistant text) | Result
 * --- | ---
 * Real launch id, supported values, complete physical line <=200 characters | Accepted
 * Same line in fences, quotes (including > blocks), HTML, PI, doctype, «», front matter or emphasis | Accepted: deliberate report counts
 * Same contexts with placeholder, wrong/missing id, or another launch's old id | Ignored
 * Several valid lines, including across replies | Accepted if all agree; disagreement stays unreported
 * Wrong agent/unsupported values, oversized line, CR/LF inside the declaration | Ignored
 * Instruction echoed with placeholder shape and real id in a separate sentence | Ignored
 * Sub-agent, tool, user, thinking or replayed text, even with real id | Ignored by provenance gate
 */
import { randomUUID } from 'node:crypto';
import type { AgentId, TurnChoice } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './auto-choice.en.ts';
import { es } from './auto-choice.es.ts';
import { reportedChoices, sameChoice } from './choice-lines.ts';
import type { supportedChoices } from './supported-choices.ts';
import type { AgentOverrides } from './turn-overrides.ts';

const words = createI18n({ catalogs: [{ en, es }] });
export const choiceText = (key: string, values?: Record<string, unknown>) =>
  words.t(
    matchLocale(
      (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
        .replace('_', '-')
        .split('.')[0],
      words.locales,
    ),
    key,
    values,
  );
type Supported = ReturnType<typeof supportedChoices>;

export function autoInstructions(
  requested: AgentOverrides,
  supported: Supported,
  launchId = '<launch-id>',
): string {
  const fields = (['model', 'effort'] as const).filter((field) => requested[field] === 'auto');
  if (!fields.length) return '';
  const lines = [
    choiceText('choices.instructions', {
      line: 'ape-choice: turn=<launch-id> model=<model> effort=<effort>',
    }),
    choiceText('choices.launchId', { id: launchId, placeholder: '<launch-id>' }),
  ];
  for (const field of fields) {
    const choices = supported[field];
    lines.push(
      choices.values.length
        ? choiceText(`choices.${field}`, { values: choices.values.join(', ') })
        : choiceText(choices.reason === 'choices.noFlags' ? 'choices.noFlags' : 'choices.noModels'),
    );
    for (const reason of new Set(choices.omitted.map((item) => item.reason)))
      if (reason !== choices.reason) lines.push(choiceText(reason));
  }
  if (supported.reason) lines.push(choiceText(supported.reason));
  return `${lines.join('\n')}\n`;
}

export function newTurnChoice(agent: AgentId, requested: AgentOverrides): TurnChoice {
  return {
    id: randomUUID(),
    agent,
    started: false,
    model: { requested: requested.model ?? null, used: null, source: 'unreported' },
    effort: { requested: requested.effort ?? null, used: null, source: 'unreported' },
  };
}

/** No reported value changes runtime flags. Fixed fields and absent defaults are immutable. */
export function startedChoice(record: TurnChoice, effective: AgentOverrides, supported: Supported) {
  record.started = true;
  for (const field of ['model', 'effort'] as const) {
    const value = effective[field];
    const available = supported[field].reason !== 'choices.noFlags';
    const fixed = available && value !== undefined && value !== 'auto';
    Object.assign(record[field], {
      used: fixed ? value : null,
      source: fixed ? 'fixed' : record[field].requested === 'auto' ? 'unreported' : 'default',
    });
  }
}

/** Surrounding markup supplies no evidence; only the private launch id and supported values do. */
export function parseReportedChoice(
  text: string,
  supported: Supported,
  launchId: string,
): AgentOverrides | undefined {
  const choices = [...reportedChoices(text, supported, launchId)];
  return choices.every((choice) => sameChoice(choice, choices[0])) ? choices[0] : undefined;
}

/** Preserve task reports; the summary claims Auto only while all valid reports agree. */
export function choiceReporter(record: TurnChoice, supported: Supported, launchId: string) {
  let first: AgentOverrides | undefined;
  let conflicted = false;
  const fields = (['model', 'effort'] as const).filter(
    (field) => record[field].requested === 'auto' && supported[field].values.length > 0,
  );
  return (text: string) => {
    if (!record.started || !fields.length) return;
    for (const choice of reportedChoices(text, supported, launchId)) {
      if (fields.some((field) => choice[field] === undefined)) continue;
      record.reports ??= [];
      record.reports.push(Object.fromEntries(fields.map((field) => [field, choice[field]])));
      conflicted ||= first !== undefined && !sameChoice(first, choice);
      first ??= choice;
      for (const field of fields)
        Object.assign(record[field], {
          used: conflicted ? null : choice[field],
          source: conflicted ? 'unreported' : 'auto',
        });
    }
  };
}
