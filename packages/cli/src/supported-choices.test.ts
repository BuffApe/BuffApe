import { AGENT_IDS, WORK } from '@buffcore/contracts/workbench';
import { checkCatalogs, createI18n } from '@buffcore/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import { askInstructions } from './commands/ui/chat/ask-person.ts';
import { en } from './commands/ui/chat/auto-choice.en.ts';
import { es } from './commands/ui/chat/auto-choice.es.ts';
import {
  autoInstructions,
  choiceReporter,
  choiceText,
  newTurnChoice,
  parseReportedChoice as parseForTurn,
  startedChoice,
} from './commands/ui/chat/auto-choice.ts';
import { acceptChoice, supportedChoices } from './commands/ui/chat/supported-choices.ts';
import { prepareSelection } from './commands/ui/chat/turn-selection.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';

afterEach(() => vi.unstubAllEnvs());
const parseReportedChoice = (text: string, supported: ReturnType<typeof supportedChoices>) =>
  parseForTurn(text.replaceAll('ape-choice:', `ape-choice: turn=${launchId}`), supported, launchId);
const launchId = 'ape-0123456789abcdef0123456789abcdef';
const efforts = ['low', 'medium', 'high', 'xhigh', 'max'];

it.each(
  AGENT_IDS.flatMap((agent) =>
    ['0.166.0', '0.167.0', '2.1.41', undefined, 'unknown'].map((version) => ({ agent, version })),
  ),
)('$agent $version states both field capabilities', ({ agent, version }) => {
  const choices = supportedChoices(agent, version, ['sonnet', 'gpt-6.1-sol', 'bad value', 'auto']);
  const flags = agent === 'claude' || agent === 'codex';
  expect(choices.model.identifiers).toBe(flags);
  expect(choices.model.values).toEqual(flags ? ['sonnet', 'gpt-6.1-sol'] : []);
  expect(choices.model.reason).toBe(flags ? 'choices.modelIdentifiers' : 'choices.noFlags');
  const omitMax = agent === 'codex' && (version === '0.166.0' || !version || version === 'unknown');
  expect(choices.effort.values).toEqual(!flags ? [] : omitMax ? efforts.slice(0, -1) : efforts);
  if (omitMax)
    expect(choices.effort.omitted).toEqual([
      {
        value: 'max',
        reason: version === '0.166.0' ? 'choices.codexMax' : 'choices.versionUnknown',
      },
    ]);
  if (!flags) expect(choices.effort.reason).toBe('choices.noFlags');
  if (flags && (!version || version === 'unknown'))
    expect(choices.reason).toBe('choices.versionUnknown');
});

it('has no invented model catalog, duplicates, unsafe values or Auto candidate', () => {
  expect(supportedChoices('claude', '2.1.41').model.values).toEqual([]);
  expect(
    supportedChoices('codex', '0.167.0', ['gpt-6.1-sol', 'gpt-6.1-sol', '--model', 'auto']).model
      .values,
  ).toEqual(['gpt-6.1-sol']);
});

it.each([
  ['codex', '0.166.0', { effort: 'max' }, 'choices.codexMax'],
  ['codex', undefined, { effort: 'max' }, 'choices.versionUnknown'],
  ['opencode', '1.0.0', { model: 'saved-model' }, 'choices.noFlags'],
  ['cursor', undefined, { effort: 'high' }, 'choices.noFlags'],
  ['claude', '2.1.41', { model: 'bad;command' }, 'choices.invalidModel'],
  ['codex', '0.167.0', { effort: 'ultra' }, 'choices.invalidEffort'],
] as const)('refuses %s %s %j with the previous choice', (agent, version, proposed, reason) => {
  const previous = { model: 'previous-model', effort: 'high' as const };
  const result = acceptChoice(agent, version, proposed, previous);
  expect(result).toMatchObject({ ok: false, choice: previous, reason });
  expect(result.choice).toBe(previous);
});

it.each(AGENT_IDS)('%s has no refusal or unsupported warning when nothing was chosen', (agent) => {
  for (const proposed of [{}, { model: 'auto', effort: 'auto' }])
    expect(acceptChoice(agent, undefined, proposed, {})).toEqual({ ok: true, choice: proposed });
  expect(autoInstructions({}, supportedChoices(agent))).toBe('');
});

it.each(['en', 'es'])('%s has short Auto instructions with only selectable fields', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const choices = supportedChoices('claude', '2.1.41', ['sonnet', 'haiku']);
  expect(autoInstructions({ model: 'sonnet', effort: 'high' }, choices)).toBe('');
  expect(autoInstructions({}, choices)).toBe('');
  const mixed = autoInstructions({ model: 'sonnet', effort: 'auto' }, choices);
  expect(mixed).toContain(choiceText('choices.effort', { values: efforts.join(', ') }));
  expect(mixed).not.toContain(choiceText('choices.model', { values: 'sonnet, haiku' }));
  expect(mixed).not.toContain('sonnet');
  const auto = autoInstructions({ model: 'auto', effort: 'auto' }, choices);
  expect(auto).toContain('sonnet, haiku');
  expect(auto).toContain('ape-choice: turn=<launch-id> model=<model> effort=<effort>');
  expect(auto).not.toContain('Opus');
  const instruction = autoInstructions({ model: 'auto', effort: 'auto' }, choices, launchId);
  expect(instruction.split(launchId)).toHaveLength(2);
  expect(instruction).not.toContain(`ape-choice: turn=${launchId}`);
  expect(parseForTurn(instruction, choices, launchId)).toBeUndefined();
  expect(autoInstructions({ model: 'auto' }, supportedChoices('claude'))).toContain(
    choiceText('choices.noModels'),
  );
  expect(autoInstructions({ effort: 'auto' }, supportedChoices('opencode'))).toContain(
    choiceText('choices.noFlags'),
  );
  expect(autoInstructions({ effort: 'auto' }, supportedChoices('codex'))).toContain(
    choiceText('choices.versionUnknown'),
  );
});

it.each(WORK)('%s candidates come only from main and the running agent', (work) => {
  const candidateWork = work === 'tests' ? 'design' : 'tests';
  const foreignWork = work === 'fixes' ? 'planning' : 'fixes';
  const run = {
    chat: { work, agent: 'claude', messages: [] },
    settings: {
      model: { [work]: 'auto', [candidateWork]: 'haiku', [foreignWork]: 'other-model' },
      effort: { [work]: 'auto' },
      modelAgent: { [work]: 'claude', [candidateWork]: 'claude', [foreignWork]: 'codex' },
      workingModel: { planning: 'draft-model' },
    },
  } as unknown as Active;
  prepareSelection(run, 'claude');
  expect(run.selection?.instructions).toContain('haiku');
  expect(run.selection?.instructions).not.toContain('other-model');
  expect(run.selection?.instructions).not.toContain('draft-model');
});

const supported = supportedChoices('claude', '2.1.41', ['sonnet', 'haiku']);
it.each([
  ['ape-choice: model=haiku effort=high', { model: 'haiku', effort: 'high' }],
  ['ape-choice: model=sonnet', { model: 'sonnet' }],
  ['ape-choice: effort=low', { effort: 'low' }],
  ['Choice follows\n\nape-choice: model=haiku effort=high', { model: 'haiku', effort: 'high' }],
] as const)('parses a supported report %s', (text, expected) => {
  expect(parseReportedChoice(text, supported)).toEqual(expected);
});

it.each([
  '',
  'ape-choice:',
  'ape-choice: model=auto',
  'ape-choice: model=unknown effort=high',
  'ape-choice: model=haiku effort=ultra',
  'ape-choice: effort=auto',
  'ape-choice: model=haiku effort=high;pwd',
  'ape-choice: model=$(pwd)',
  'ape-choice: model=haiku extra=command',
  'ape-choice: effort=high model=haiku',
  'prefix ape-choice: model=haiku',
  'ape-choice: model=haiku\nape-choice: effort=low',
  `ape-choice: model=${'a'.repeat(1000)}`,
])('ignores malformed, repeated or injected report %j', (text) => {
  expect(parseReportedChoice(text, supported)).toBeUndefined();
});

it('keeps fixed fields and defaults, but revokes Auto on conflicting reports', () => {
  const record = newTurnChoice('claude', { model: 'sonnet', effort: 'auto' });
  const send = choiceReporter(record, supported, launchId);
  const report = (text: string) =>
    send(text.replaceAll('ape-choice:', `ape-choice: turn=${launchId}`));
  report('ape-choice: model=haiku effort=low');
  expect(record.started).toBe(false);
  startedChoice(record, { model: 'sonnet', effort: 'auto' }, supported);
  report('ape-choice: model=haiku effort=low');
  report('ape-choice: model=sonnet effort=high');
  expect(record.model).toEqual({ requested: 'sonnet', used: 'sonnet', source: 'fixed' });
  expect(record.effort).toEqual({ requested: 'auto', used: null, source: 'unreported' });
  expect(record.reports).toEqual([{ effort: 'low' }, { effort: 'high' }]);
  const defaults = newTurnChoice('claude', {});
  startedChoice(defaults, {}, supported);
  choiceReporter(defaults, supported, launchId)('ape-choice: model=haiku effort=high');
  expect(defaults.model).toEqual({ requested: null, used: null, source: 'default' });
});

it('does not consume a fixed-only or incomplete report as an Auto choice', () => {
  const record = newTurnChoice('claude', { model: 'auto', effort: 'auto' });
  startedChoice(record, { model: 'auto', effort: 'auto' }, supported);
  const send = choiceReporter(record, supported, launchId);
  const report = (text: string) =>
    send(text.replaceAll('ape-choice:', `ape-choice: turn=${launchId}`));
  report('ape-choice: model=haiku');
  expect(record.model.source).toBe('unreported');
  report('ape-choice: model=haiku\neffort=high');
  report('ape-choice: model=haiku\reffort=high');
  expect(record.model.source).toBe('unreported');
  expect(record.reports).toBeUndefined();
  report('ape-choice: model=haiku effort=high');
  expect(record.model.source).toBe('auto');
  expect(record.effort.source).toBe('auto');
});

it('agreement is required within a reply and across replies; conflict cannot be repaired', () => {
  for (const together of [true, false]) {
    const record = newTurnChoice('claude', { model: 'auto', effort: 'auto' });
    startedChoice(record, { model: 'auto', effort: 'auto' }, supported);
    const report = choiceReporter(record, supported, launchId);
    const line = `ape-choice: turn=${launchId} model=haiku effort=high`;
    if (together) report(`${line}\n${line.replace('high', 'low')}`);
    else {
      report(line);
      report(line.replace('high', 'low'));
    }
    report(line);
    expect(record.model).toMatchObject({ used: null, source: 'unreported' });
    expect(record.effort).toMatchObject({ used: null, source: 'unreported' });
    expect(record.reports).toHaveLength(3);
  }
});

it('the loop has no fixed overrides or task choice instructions for its own runtime', () => {
  const run = {
    chat: { work: 'loop', messages: [] },
    settings: {
      model: { planning: 'sonnet' },
      effort: { planning: 'high' },
    },
  } as unknown as Active;
  prepareSelection(run, 'claude');
  // Only the ask line's instructions, which every launch gets; no Auto choice text.
  expect(run.selection?.instructions).toBe(askInstructions(run.selection?.launchId as string));
  expect(run.selection?.record.model.requested).toBeNull();
  expect(run.selection?.record.effort.requested).toBeNull();
});

it('has complete en/es catalogs and pseudo-localized reasons', () => {
  expect(Object.keys(en)).toEqual(Object.keys(es));
  expect(checkCatalogs(en, { es })).toEqual([]);
  const i18n = createI18n({ catalogs: [{ en, es }], pseudo: true });
  for (const key of Object.keys(en)) {
    expect(i18n.t('es', key, { values: 'haiku', line: 'ape-choice:' })).not.toBe(key);
    expect(i18n.t('en-XA', key, { values: 'haiku', line: 'ape-choice:' })).not.toBe(
      i18n.t('en', key, { values: 'haiku', line: 'ape-choice:' }),
    );
  }
});
