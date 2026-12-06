/** Generation strings: the English source. */
export default {
  'generation.actions.start_run': 'Generate content',
  'generation.actions.start_translation': 'Translate a content set',
  'generation.actions.cancel_run': 'Cancel a generation run',
  'generation.actions.send_back_item': 'Send an item back to regenerate',
  'generation.errors.kindNotGenerated': "Runs can't generate that kind of content.",
  'generation.errors.runEnded': 'This run has already ended.',
  'generation.errors.notGenerated':
    'Only a draft a generation run wrote can be sent back to regenerate. Edit this one by hand.',
  'generation.errors.humanTranslationOnly':
    'People translate this kind of content, never AI. Ask a qualified translator.',
  'generation.errors.setNotTranslatable':
    'AI translates a published set whose items are all one kind in one language, into another language the app offers.',
  'generation.checks.shape':
    "{path} isn't shaped like the source. Keep every field, list and number as it is.",
  'generation.checks.placeholders': "{path} must keep the source's placeholders: {names}.",
  'generation.checks.glossary': 'Use the glossary: {terms}.',
  'generation.checks.glossaryTerm': '“{term}” as “{approved}”',
  'generation.checks.icu': "The text isn't a valid message: check its braces and plural forms.",
  'generation.checks.markup': 'The text adds tags the source lacks: {tags}.',
  'generation.checks.length':
    'The text is {length, number} characters; keep it within {max, number}, near the source.',
  'generation.switches.content.qa':
    "AI QA of one generated content item by the product's playbook: passed, or the reasons it fails.",
  'generation.switches.i18n.translate':
    "Translate a set's content items into another language, keeping their shape, placeholders and the glossary's terms.",
} satisfies Record<string, string>;
