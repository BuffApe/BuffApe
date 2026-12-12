// The `ape-content-template` skill's example, as a product writes it: a case study's start.
import { pageTemplates } from '../../../server.ts';

export const caseStudyTemplate = pageTemplates.add({
  'extras.case_study': {
    kind: 'case_study',
    label: 'extras.templates.caseStudy',
    summary: 'What changed, in one line.',
    fields: { client: 'Example Co.' },
    body: [
      { type: 'heading', version: 1, settings: { level: 2, text: 'The problem' } },
      { type: 'paragraph', version: 1, settings: { text: 'What was hard before.' } },
      { type: 'extras.before_after', version: 2, settings: { before: 'Hours', after: 'Minutes' } },
    ],
  },
});
