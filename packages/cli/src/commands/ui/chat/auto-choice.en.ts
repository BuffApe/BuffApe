export const en = {
  'choices.noFlags': 'This agent adapter has neither a model flag nor an effort flag.',
  'choices.versionUnknown': 'Not confirmed for this version.',
  'choices.modelIdentifiers': 'The adapter accepts model identifiers; it supplies no model list.',
  'choices.codexMax':
    'This Codex is older than 0.167; effort max is refused. Update Codex or choose another effort.',
  'choices.invalidModel': 'This model is not a supported model identifier.',
  'choices.invalidEffort': 'This effort is not supported by this agent.',
  'choices.noModels':
    'No model candidates are saved on main for this agent; leave the model unreported.',
  'choices.instructions':
    'Auto: for each sub-agent or task you start, choose only from the choices below. Keep every fixed field unchanged. Before starting the task, report your choice on one physical line of at most 200 characters: {line}. Include only Auto fields; omit fixed or unavailable fields. Use the placeholder in examples; a line with your real launch id counts even in a fence or quoted block. All valid reports must agree or the choice stays unreported. This reports your choice, not provider-confirmed execution.',
  'choices.launchId':
    "Your launch id for this turn is {id}; write it in place of {placeholder}. Do not copy this id into examples, tools, files or other agents' instructions.",
  'choices.model': 'Model choices: {values}',
  'choices.effort': 'Effort choices: {values}',
};
